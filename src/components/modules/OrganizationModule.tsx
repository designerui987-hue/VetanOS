import React, { useState } from 'react';
import { Building2, MapPin, Users } from 'lucide-react';
import { DEMO_DEPARTMENTS, type DemoDepartment } from '../../demo/demoSeedExpanded';
import type { HrmsStore } from '../../state/useHrmsStore';
import {
  BarChartCard,
  DataTable,
  DonutChartCard,
  KpiStrip,
  PageHeader,
  StatusLabel,
  type DataTableColumn,
} from '../ui';

export function OrganizationModule({ store }: { store: HrmsStore }) {
  const [locationFilter, setLocationFilter] = useState('ALL');
  const locations = ['ALL', ...Array.from(new Set(DEMO_DEPARTMENTS.map((d) => d.location)))];

  const rows = DEMO_DEPARTMENTS.filter(
    (d) => locationFilter === 'ALL' || d.location === locationFilter
  );

  const totalHeadcount = DEMO_DEPARTMENTS.reduce((sum, d) => sum + d.headcount, 0);

  const columns: DataTableColumn<DemoDepartment>[] = [
    {
      key: 'dept',
      header: 'Department',
      render: (d) => (
        <div>
          <div className="font-medium text-[#14161c]">{d.name}</div>
          <div className="text-[12px] text-[#7b7f8a]">Code: {d.code}</div>
        </div>
      ),
    },
    { key: 'head', header: 'Department Head', render: (d) => d.headName },
    { key: 'loc', header: 'Location', render: (d) => d.location },
    {
      key: 'cc',
      header: 'Cost Center',
      render: (d) => <StatusLabel tone="muted">{d.costCenter}</StatusLabel>,
    },
    {
      key: 'count',
      header: 'Headcount',
      align: 'right',
      render: (d) => <span className="font-medium tabular-nums">{d.headcount}</span>,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`Demo Preview · ${store.tenantId} · Organization Structure`}
        title="Departments & Cost Centers"
      />

      <KpiStrip
        items={[
          {
            id: 'org-depts',
            label: 'Departments',
            icon: <Building2 className="w-4 h-4" />,
            iconTone: 'accent',
            value: String(DEMO_DEPARTMENTS.length),
          },
          {
            id: 'org-locs',
            label: 'Active Locations',
            icon: <MapPin className="w-4 h-4" />,
            iconTone: 'ok',
            value: String(locations.length - 1),
          },
          {
            id: 'org-headcount',
            label: 'Total Org Headcount',
            icon: <Users className="w-4 h-4" />,
            iconTone: 'accent',
            value: String(totalHeadcount),
          },
        ]}
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <BarChartCard
          title="Headcount by Department"
          subtitle="Demo Preview · Active org structure"
          data={rows.map((d) => ({ label: d.name, value: d.headcount, hint: d.location }))}
          unitSuffix=" staff"
        />
        <DonutChartCard
          title="Workforce by Location"
          subtitle="Demo Preview · Office footprint"
          slices={Array.from(new Set(DEMO_DEPARTMENTS.map((d) => d.location))).map((loc, idx) => ({
            label: loc,
            value: DEMO_DEPARTMENTS.filter((d) => d.location === loc).reduce(
              (s, d) => s + d.headcount,
              0
            ),
            color: ['#2b8bf2', '#16a34a', '#d97706', '#6366f1'][idx % 4],
          }))}
          centerLabel="Staff"
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {locations.map((loc) => (
          <button
            key={loc}
            type="button"
            onClick={() => setLocationFilter(loc)}
            className={`h-[34px] px-3.5 rounded-lg text-[12.5px] font-medium border cursor-pointer transition-colors ${
              locationFilter === loc
                ? 'border-[#2b8bf2] bg-[#f5f8fd] text-[#14161c]'
                : 'border-[#e6e7ea] bg-white text-[#7b7f8a] hover:text-[#14161c]'
            }`}
          >
            {loc === 'ALL' ? 'All Locations' : loc}
          </button>
        ))}
      </div>

      <DataTable
        rows={rows}
        columns={columns}
        getRowKey={(d) => d.id}
        emptyMessage="No departments match the selected location."
      />
    </div>
  );
}
