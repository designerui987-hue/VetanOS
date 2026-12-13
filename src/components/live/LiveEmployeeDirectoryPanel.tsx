import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Mail,
  Pencil,
  RefreshCw,
  Search,
  UserPlus,
} from 'lucide-react';
import { useRbac } from '../../hooks/useRbac';
import {
  EMPLOYMENT_STATUSES,
  EMPLOYMENT_TYPES,
  type EmployeeDirectoryDto,
  type EmployeeListScope,
  type EmployeeSortField,
  type EmploymentStatus,
  type EmploymentType,
  callCreateEmployee,
  callListEmployees,
  callUpdateEmployee,
  filterAndSortEmployees,
  formatEmployeeMasterError,
} from '../../services/employeeMasterService';
import type { UserProfile } from '../../services/userProfileService';
import {
  ConfirmDialog,
  DataTable,
  ModalDialog,
  SkeletonKpiStrip,
  SlideOverDrawer,
  StatusLabel,
  type DataTableColumn,
} from '../ui';

interface LiveEmployeeDirectoryPanelProps {
  callerProfile: UserProfile;
  onNavigateToInvitations?: () => void;
}

function employmentStatusTone(status: EmploymentStatus): 'ok' | 'warn' | 'danger' | 'muted' {
  if (status === 'ACTIVE') return 'ok';
  if (status === 'ONBOARDING' || status === 'PROBATION' || status === 'ON_NOTICE') return 'warn';
  return 'danger';
}

export function LiveEmployeeDirectoryPanel({
  callerProfile,
  onNavigateToInvitations,
}: LiveEmployeeDirectoryPanelProps) {
  const rbac = useRbac();
  const canCreate = rbac.can('people.create', { tenantId: callerProfile.tenantId });
  const canUpdate = rbac.can('people.update', { tenantId: callerProfile.tenantId });
  const canInvite = rbac.can('administration.provision_users', {
    tenantId: callerProfile.tenantId,
  });

  const [employees, setEmployees] = useState<EmployeeDirectoryDto[]>([]);
  const [scope, setScope] = useState<EmployeeListScope>('self');
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  // Filters & sorting
  const [query, setQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<EmploymentStatus | 'ALL'>('ALL');
  const [sortBy, setSortBy] = useState<EmployeeSortField>('name_asc');

  // Create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const creatingRef = useRef(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [newEmployeeId, setNewEmployeeId] = useState('');
  const [newFirstName, setNewFirstName] = useState('');
  const [newLastName, setNewLastName] = useState('');
  const [newWorkEmail, setNewWorkEmail] = useState('');
  const [newDepartment, setNewDepartment] = useState('');
  const [newDesignation, setNewDesignation] = useState('');
  const [newManagerId, setNewManagerId] = useState('');
  const [newJoiningDate, setNewJoiningDate] = useState('');
  const [newEmploymentType, setNewEmploymentType] = useState<EmploymentType>('FULL_TIME');
  const [newEmploymentStatus, setNewEmploymentStatus] = useState<EmploymentStatus>('ACTIVE');
  const [newWorkLocation, setNewWorkLocation] = useState('');

  // Drawer & edit / status
  const [selected, setSelected] = useState<EmployeeDirectoryDto | null>(null);
  const [editing, setEditing] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [editFirstName, setEditFirstName] = useState('');
  const [editLastName, setEditLastName] = useState('');
  const [editDepartment, setEditDepartment] = useState('');
  const [editDesignation, setEditDesignation] = useState('');
  const [editManagerId, setEditManagerId] = useState('');
  const [editEmploymentType, setEditEmploymentType] = useState<EmploymentType>('FULL_TIME');
  const [editWorkLocation, setEditWorkLocation] = useState('');
  const [pendingStatusChange, setPendingStatusChange] = useState<EmploymentStatus | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const loadDirectory = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await callListEmployees({
        employmentStatus: statusFilter === 'ALL' ? undefined : statusFilter,
        pageSize: 25,
      });
      setEmployees(res.employees);
      setScope(res.scope);
      setNextCursor(res.nextCursor);
      setHasMore(res.hasMore);
    } catch (err) {
      setEmployees([]);
      setNextCursor(null);
      setHasMore(false);
      setLoadError(formatEmployeeMasterError(err, 'loading employee directory'));
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void loadDirectory();
  }, [loadDirectory]);

  const handleLoadMore = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    setLoadError(null);
    try {
      const res = await callListEmployees({
        employmentStatus: statusFilter === 'ALL' ? undefined : statusFilter,
        pageSize: 25,
        cursor: nextCursor,
      });
      setEmployees((prev) => {
        const seen = new Set(prev.map((e) => e.employeeId));
        return [...prev, ...res.employees.filter((e) => !seen.has(e.employeeId))];
      });
      setNextCursor(res.nextCursor);
      setHasMore(res.hasMore);
    } catch (err) {
      setLoadError(formatEmployeeMasterError(err, 'loading more employees'));
    } finally {
      setLoadingMore(false);
    }
  };

  const departments = useMemo(
    () => Array.from(new Set(employees.map((e) => e.department).filter(Boolean))).sort(),
    [employees]
  );

  const visibleEmployees = useMemo(
    () =>
      filterAndSortEmployees(employees, {
        query,
        department: deptFilter,
        employmentStatus: statusFilter,
        sortBy,
      }),
    [employees, query, deptFilter, statusFilter, sortBy]
  );

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creatingRef.current) return;
    creatingRef.current = true;
    setCreating(true);
    setCreateError(null);
    try {
      const created = await callCreateEmployee({
        employeeId: newEmployeeId.trim() || undefined,
        firstName: newFirstName.trim(),
        lastName: newLastName.trim(),
        workEmail: newWorkEmail.trim(),
        department: newDepartment.trim(),
        designation: newDesignation.trim(),
        managerId: newManagerId.trim() || null,
        joiningDate: newJoiningDate.trim(),
        employmentType: newEmploymentType,
        employmentStatus: newEmploymentStatus,
        workLocation: newWorkLocation.trim(),
      });
      setCreateOpen(false);
      setNewEmployeeId('');
      setNewFirstName('');
      setNewLastName('');
      setNewWorkEmail('');
      setNewDepartment('');
      setNewDesignation('');
      setNewManagerId('');
      setNewJoiningDate('');
      setNewWorkLocation('');
      setBanner(
        `Employee ${created.displayName} (${created.employeeId}) created in ${created.department}.`
      );
      await loadDirectory();
    } catch (err) {
      setCreateError(formatEmployeeMasterError(err, 'creating employee'));
    } finally {
      creatingRef.current = false;
      setCreating(false);
    }
  };

  const openDrawer = (emp: EmployeeDirectoryDto) => {
    setSelected(emp);
    setEditing(false);
    setEditError(null);
    setEditFirstName(emp.firstName);
    setEditLastName(emp.lastName);
    setEditDepartment(emp.department);
    setEditDesignation(emp.designation);
    setEditManagerId(emp.managerId ?? '');
    setEditEmploymentType(emp.employmentType);
    setEditWorkLocation(emp.workLocation);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || savingEdit) return;
    setSavingEdit(true);
    setEditError(null);
    try {
      const updated = await callUpdateEmployee({
        employeeId: selected.employeeId,
        firstName: editFirstName.trim(),
        lastName: editLastName.trim(),
        department: editDepartment.trim(),
        designation: editDesignation.trim(),
        managerId: editManagerId.trim() || null,
        employmentType: editEmploymentType,
        workLocation: editWorkLocation.trim(),
      });
      setSelected(updated);
      setEditing(false);
      setBanner(`Updated employee record for ${updated.displayName} (${updated.employeeId}).`);
      await loadDirectory();
    } catch (err) {
      setEditError(formatEmployeeMasterError(err, 'updating employee'));
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmStatusChange = async () => {
    if (!selected || !pendingStatusChange || updatingStatus) return;
    setUpdatingStatus(true);
    setEditError(null);
    try {
      const updated = await callUpdateEmployee({
        employeeId: selected.employeeId,
        employmentStatus: pendingStatusChange,
      });
      setSelected(updated);
      setBanner(
        `Employment status for ${updated.employeeId} updated to ${updated.employmentStatus}.`
      );
      await loadDirectory();
    } catch (err) {
      setEditError(formatEmployeeMasterError(err, 'updating employment status'));
    } finally {
      setUpdatingStatus(false);
      setPendingStatusChange(null);
    }
  };

  const columns: DataTableColumn<EmployeeDirectoryDto>[] = [
    {
      key: 'emp',
      header: 'Employee',
      render: (e) => (
        <div>
          <div className="font-medium text-[#14161c]">{e.displayName}</div>
          <div className="text-[12px] text-[#7b7f8a]">{e.workEmail}</div>
        </div>
      ),
    },
    {
      key: 'id',
      header: 'Employee ID',
      render: (e) => <span className="tabular-nums font-medium text-[#14161c]">{e.employeeId}</span>,
    },
    {
      key: 'dept',
      header: 'Department & Role',
      render: (e) => (
        <div>
          <div className="text-[#14161c]">{e.department}</div>
          <div className="text-[12px] text-[#7b7f8a]">{e.designation}</div>
        </div>
      ),
    },
    {
      key: 'loc',
      header: 'Location',
      render: (e) => <span className="text-[#4b5563]">{e.workLocation}</span>,
    },
    {
      key: 'status',
      header: 'Employment Status',
      render: (e) => (
        <StatusLabel tone={employmentStatusTone(e.employmentStatus)}>
          {e.employmentStatus}
        </StatusLabel>
      ),
    },
    {
      key: 'auth',
      header: 'Account Link',
      align: 'right',
      render: (e) => (
        <StatusLabel tone={e.userUid ? 'ok' : 'muted'}>
          {e.userUid ? 'LINKED' : 'UNINVITED'}
        </StatusLabel>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      {banner && (
        <div
          role="status"
          className="border border-[#bbf7d0] bg-[#f0fdf4] p-3.5 text-[13px] text-[#166534] flex items-center justify-between gap-2"
        >
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{banner}</span>
          </span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-[12px] underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {loadError && (
        <div
          role="alert"
          className="border border-[#f5c2c7] bg-[#fff5f5] p-4 flex items-center justify-between gap-3 text-[13px] text-[#991b1b]"
        >
          <span className="inline-flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{loadError}</span>
          </span>
          <button
            type="button"
            onClick={() => void loadDirectory()}
            className="h-[32px] px-3 border border-[#dc2626] bg-white text-[12px] font-medium cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Search, Filters & Actions */}
      <div className="border border-[#e6e7ea] bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-[12px] text-[#7b7f8a]">
            Live `/employees` Directory · Scope: <strong className="text-[#14161c] uppercase">{scope}</strong>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadDirectory()}
              className="h-[34px] px-3 border border-[#e6e7ea] hover:border-[#14161c] disabled:opacity-50 text-[12.5px] font-medium text-[#14161c] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            {canCreate && (
              <button
                type="button"
                onClick={() => {
                  setCreateError(null);
                  setCreateOpen(true);
                }}
                className="h-[34px] px-3.5 bg-[#2b8bf2] hover:bg-[#1f78dc] text-white text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Add Employee</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-5 relative">
            <Search className="w-4 h-4 text-[#7b7f8a] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              aria-label="Search employees"
              placeholder="Search name, ID, email, designation..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="w-full h-[38px] pl-9 pr-3 border border-[#e6e7ea] text-[13px] focus:border-[#2b8bf2] focus:outline-none"
            />
          </div>
          <div className="lg:col-span-3">
            <select
              aria-label="Filter by department"
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="w-full h-[38px] px-3 border border-[#e6e7ea] bg-white text-[13px]"
            >
              <option value="ALL">All Departments</option>
              {departments.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
          <div className="lg:col-span-2">
            <select
              aria-label="Filter by employment status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as EmploymentStatus | 'ALL')}
              className="w-full h-[38px] px-3 border border-[#e6e7ea] bg-white text-[13px]"
            >
              <option value="ALL">All Statuses</option>
              {EMPLOYMENT_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>
          <div className="lg:col-span-2">
            <select
              aria-label="Sort employees"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as EmployeeSortField)}
              className="w-full h-[38px] px-3 border border-[#e6e7ea] bg-white text-[13px]"
            >
              <option value="name_asc">Name (A–Z)</option>
              <option value="name_desc">Name (Z–A)</option>
              <option value="id_asc">Employee ID</option>
              <option value="joining_desc">Newest Joiners</option>
            </select>
          </div>
        </div>
      </div>

      {loading ? (
        <SkeletonKpiStrip count={4} />
      ) : (
        <DataTable
          rows={visibleEmployees}
          columns={columns}
          getRowKey={(e) => e.id}
          onRowClick={openDrawer}
          minWidthClassName="min-w-[780px]"
          emptyMessage="No employee master records found in this tenant."
        />
      )}

      {hasMore && (
        <div className="flex justify-center pt-1">
          <button
            type="button"
            disabled={loadingMore}
            onClick={() => void handleLoadMore()}
            className="h-[38px] px-4 border border-[#e6e7ea] hover:border-[#14161c] disabled:opacity-50 bg-white text-[13px] font-medium text-[#14161c] inline-flex items-center gap-2 cursor-pointer"
          >
            {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>Load More Employees</span>
          </button>
        </div>
      )}

      {/* Create Employee Modal */}
      <ModalDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Add Employee Master Record"
        subtitle="Creates a tenant-scoped /employees record. Login account activation stays separate via Invitations."
        maxWidthClass="max-w-[560px]"
      >
        <form onSubmit={(e) => void handleCreateSubmit(e)} className="space-y-3 text-[13px]">
          {createError && (
            <div role="alert" className="border border-[#f5c2c7] bg-[#fff5f5] p-3 text-[#991b1b]">
              {createError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-medium mb-1">First Name *</label>
              <input
                type="text"
                required
                value={newFirstName}
                onChange={(e) => setNewFirstName(e.target.value)}
                className="w-full h-[36px] px-3 border border-[#e6e7ea]"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium mb-1">Last Name *</label>
              <input
                type="text"
                required
                value={newLastName}
                onChange={(e) => setNewLastName(e.target.value)}
                className="w-full h-[36px] px-3 border border-[#e6e7ea]"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium mb-1">Work Email *</label>
              <input
                type="email"
                required
                value={newWorkEmail}
                onChange={(e) => setNewWorkEmail(e.target.value)}
                className="w-full h-[36px] px-3 border border-[#e6e7ea]"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium mb-1">Employee ID (optional)</label>
              <input
                type="text"
                placeholder="Auto-generated if blank"
                value={newEmployeeId}
                onChange={(e) => setNewEmployeeId(e.target.value)}
                className="w-full h-[36px] px-3 border border-[#e6e7ea]"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium mb-1">Department *</label>
              <input
                type="text"
                required
                value={newDepartment}
                onChange={(e) => setNewDepartment(e.target.value)}
                className="w-full h-[36px] px-3 border border-[#e6e7ea]"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium mb-1">Designation *</label>
              <input
                type="text"
                required
                value={newDesignation}
                onChange={(e) => setNewDesignation(e.target.value)}
                className="w-full h-[36px] px-3 border border-[#e6e7ea]"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium mb-1">Joining Date *</label>
              <input
                type="date"
                required
                value={newJoiningDate}
                onChange={(e) => setNewJoiningDate(e.target.value)}
                className="w-full h-[36px] px-3 border border-[#e6e7ea]"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium mb-1">Work Location *</label>
              <input
                type="text"
                required
                value={newWorkLocation}
                onChange={(e) => setNewWorkLocation(e.target.value)}
                className="w-full h-[36px] px-3 border border-[#e6e7ea]"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium mb-1">Employment Type</label>
              <select
                value={newEmploymentType}
                onChange={(e) => setNewEmploymentType(e.target.value as EmploymentType)}
                className="w-full h-[36px] px-3 border border-[#e6e7ea] bg-white"
              >
                {EMPLOYMENT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-medium mb-1">Employment Status</label>
              <select
                value={newEmploymentStatus}
                onChange={(e) => setNewEmploymentStatus(e.target.value as EmploymentStatus)}
                className="w-full h-[36px] px-3 border border-[#e6e7ea] bg-white"
              >
                {EMPLOYMENT_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[12px] font-medium mb-1">Reporting Manager ID (optional)</label>
              <input
                type="text"
                placeholder="e.g. EMP-1001"
                value={newManagerId}
                onChange={(e) => setNewManagerId(e.target.value)}
                className="w-full h-[36px] px-3 border border-[#e6e7ea]"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-[#e6e7ea]">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="h-[36px] px-4 border border-[#e6e7ea] text-[#14161c] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="h-[36px] px-4 bg-[#2b8bf2] hover:bg-[#1f78dc] disabled:opacity-50 text-white font-medium inline-flex items-center gap-2 cursor-pointer"
            >
              {creating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{creating ? 'Creating...' : 'Create Employee'}</span>
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Employee Details & Edit Drawer */}
      <SlideOverDrawer
        open={selected !== null}
        onClose={() => {
          setSelected(null);
          setEditing(false);
          setEditError(null);
        }}
        title={selected?.displayName ?? ''}
        subtitle={selected ? `${selected.employeeId} · ${selected.designation}` : undefined}
      >
        {selected && (
          <div className="space-y-5 text-[13px]">
            {editError && (
              <div role="alert" className="border border-[#f5c2c7] bg-[#fff5f5] p-3 text-[#991b1b]">
                {editError}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div className="border border-[#e6e7ea] p-3 bg-[#fafbfc]">
                <div className="text-[11px] uppercase text-[#7b7f8a]">Employment Status</div>
                <div className="mt-1">
                  <StatusLabel tone={employmentStatusTone(selected.employmentStatus)}>
                    {selected.employmentStatus}
                  </StatusLabel>
                </div>
              </div>
              <div className="border border-[#e6e7ea] p-3 bg-[#fafbfc]">
                <div className="text-[11px] uppercase text-[#7b7f8a]">Login Account Link</div>
                <div className="mt-1">
                  <StatusLabel tone={selected.userUid ? 'ok' : 'muted'}>
                    {selected.userUid ? 'LINKED' : 'NOT INVITED'}
                  </StatusLabel>
                </div>
              </div>
            </div>

            {!editing ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-[14px] font-medium text-[#14161c] m-0">Master Profile</h3>
                  {canUpdate && (
                    <button
                      type="button"
                      onClick={() => setEditing(true)}
                      className="text-[12.5px] font-medium text-[#2b8bf2] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Edit Record</span>
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-3 border border-[#e6e7ea] p-3.5">
                  <div>
                    <div className="text-[11.5px] text-[#7b7f8a]">Work Email</div>
                    <div className="font-medium break-all">{selected.workEmail}</div>
                  </div>
                  <div>
                    <div className="text-[11.5px] text-[#7b7f8a]">Department</div>
                    <div className="font-medium">{selected.department}</div>
                  </div>
                  <div>
                    <div className="text-[11.5px] text-[#7b7f8a]">Employment Type</div>
                    <div className="font-medium">{selected.employmentType}</div>
                  </div>
                  <div>
                    <div className="text-[11.5px] text-[#7b7f8a]">Joining Date</div>
                    <div className="font-medium tabular-nums">{selected.joiningDate}</div>
                  </div>
                  <div>
                    <div className="text-[11.5px] text-[#7b7f8a]">Work Location</div>
                    <div className="font-medium">{selected.workLocation}</div>
                  </div>
                  <div>
                    <div className="text-[11.5px] text-[#7b7f8a]">Reporting Manager</div>
                    <div className="font-medium tabular-nums">{selected.managerId ?? 'None'}</div>
                  </div>
                </div>
              </div>
            ) : (
              <form onSubmit={(e) => void handleSaveEdit(e)} className="space-y-3 border border-[#e6e7ea] p-4">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[12px] font-medium mb-1">First Name</label>
                    <input
                      type="text"
                      required
                      value={editFirstName}
                      onChange={(e) => setEditFirstName(e.target.value)}
                      className="w-full h-[34px] px-2.5 border border-[#e6e7ea]"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-medium mb-1">Last Name</label>
                    <input
                      type="text"
                      required
                      value={editLastName}
                      onChange={(e) => setEditLastName(e.target.value)}
                      className="w-full h-[34px] px-2.5 border border-[#e6e7ea]"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-medium mb-1">Department</label>
                    <input
                      type="text"
                      required
                      value={editDepartment}
                      onChange={(e) => setEditDepartment(e.target.value)}
                      className="w-full h-[34px] px-2.5 border border-[#e6e7ea]"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-medium mb-1">Designation</label>
                    <input
                      type="text"
                      required
                      value={editDesignation}
                      onChange={(e) => setEditDesignation(e.target.value)}
                      className="w-full h-[34px] px-2.5 border border-[#e6e7ea]"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-medium mb-1">Location</label>
                    <input
                      type="text"
                      required
                      value={editWorkLocation}
                      onChange={(e) => setEditWorkLocation(e.target.value)}
                      className="w-full h-[34px] px-2.5 border border-[#e6e7ea]"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-medium mb-1">Employment Type</label>
                    <select
                      value={editEmploymentType}
                      onChange={(e) => setEditEmploymentType(e.target.value as EmploymentType)}
                      className="w-full h-[34px] px-2.5 border border-[#e6e7ea] bg-white"
                    >
                      {EMPLOYMENT_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-span-2">
                    <label className="block text-[12px] font-medium mb-1">Reporting Manager ID</label>
                    <input
                      type="text"
                      value={editManagerId}
                      onChange={(e) => setEditManagerId(e.target.value)}
                      className="w-full h-[34px] px-2.5 border border-[#e6e7ea]"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditing(false)}
                    className="h-[34px] px-3 border border-[#e6e7ea] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingEdit}
                    className="h-[34px] px-3.5 bg-[#2b8bf2] text-white font-medium cursor-pointer"
                  >
                    {savingEdit ? 'Saving...' : 'Save Changes'}
                  </button>
                </div>
              </form>
            )}

            {canUpdate && (
              <div className="border-t border-[#e6e7ea] pt-4 space-y-2.5">
                <div className="text-[13.5px] font-medium text-[#14161c]">
                  Employment Status Transitions
                </div>
                <div className="flex flex-wrap gap-2">
                  {EMPLOYMENT_STATUSES.filter((st) => st !== selected.employmentStatus).map((st) => (
                    <button
                      key={st}
                      type="button"
                      disabled={updatingStatus}
                      onClick={() => setPendingStatusChange(st)}
                      className="h-[32px] px-3 border border-[#e6e7ea] hover:border-[#2b8bf2] text-[12px] font-medium text-[#14161c] cursor-pointer"
                    >
                      Set {st}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {!selected.userUid && canInvite && onNavigateToInvitations && (
              <div className="border-t border-[#e6e7ea] pt-4">
                <button
                  type="button"
                  onClick={() => {
                    setSelected(null);
                    onNavigateToInvitations();
                  }}
                  className="h-[36px] px-4 border border-[#2b8bf2] text-[#2b8bf2] hover:bg-[#f5f8fd] text-[12.5px] font-medium inline-flex items-center gap-2 cursor-pointer"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>Invite Employee to Activate Login</span>
                </button>
              </div>
            )}
          </div>
        )}
      </SlideOverDrawer>

      <ConfirmDialog
        open={pendingStatusChange !== null}
        onClose={() => setPendingStatusChange(null)}
        onConfirm={() => void handleConfirmStatusChange()}
        title="Confirm Employment Status Change"
        message={`Change employment status of ${selected?.displayName ?? ''} (${selected?.employeeId ?? ''}) from ${selected?.employmentStatus ?? ''} to ${pendingStatusChange ?? ''}? This action is audited server-side.`}
        confirmLabel={`Set ${pendingStatusChange ?? ''}`}
        tone={pendingStatusChange === 'EXITED' ? 'danger' : 'primary'}
      />
    </div>
  );
}
