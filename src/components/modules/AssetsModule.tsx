import React, { useState } from 'react';
import { CheckCircle2, Laptop, Wrench } from 'lucide-react';
import { DEMO_ASSETS, type DemoAssetItem } from '../../demo/demoSeedExpanded';
import type { HrmsStore } from '../../state/useHrmsStore';
import {
  DataTable,
  DonutChartCard,
  KpiStrip,
  PageHeader,
  StatusLabel,
  type DataTableColumn,
} from '../ui';

export function AssetsModule({ store }: { store: HrmsStore }) {
  const [statusFilter, setStatusFilter] = useState<'ALL' | DemoAssetItem['status']>('ALL');

  const rows = DEMO_ASSETS.filter(
    (a) => statusFilter === 'ALL' || a.status === statusFilter
  );

  const columns: DataTableColumn<DemoAssetItem>[] = [
    { key: 'tag', header: 'Asset Tag', render: (a) => <span className="font-medium tabular-nums text-[#14161c]">{a.assetTag}</span> },
    { key: 'model', header: 'Model / Spec', render: (a) => a.model },
    { key: 'cat', header: 'Category', render: (a) => <StatusLabel tone="muted">{a.category}</StatusLabel> },
    { key: 'assigned', header: 'Assigned To', render: (a) => a.assignedTo ?? 'Unassigned' },
    { key: 'loc', header: 'Location', render: (a) => a.location },
    {
      key: 'status',
      header: 'Status',
      align: 'right',
      render: (a) => (
        <StatusLabel tone={a.status === 'ASSIGNED' ? 'ok' : a.status === 'IN_STOCK' ? 'muted' : 'warn'}>
          {a.status}
        </StatusLabel>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`Demo Preview · ${store.tenantId} · IT Inventory`}
        title="Asset Management"
      />

      <KpiStrip
        items={[
          {
            id: 'total-assets',
            label: 'Total Assets',
            icon: <Laptop className="w-4 h-4" />,
            iconTone: 'accent',
            value: String(DEMO_ASSETS.length),
          },
          {
            id: 'assigned-assets',
            label: 'Assigned',
            icon: <CheckCircle2 className="w-4 h-4" />,
            iconTone: 'ok',
            value: String(DEMO_ASSETS.filter((a) => a.status === 'ASSIGNED').length),
          },
          {
            id: 'maint-assets',
            label: 'In Maintenance',
            icon: <Wrench className="w-4 h-4" />,
            iconTone: 'warn',
            value: String(DEMO_ASSETS.filter((a) => a.status === 'MAINTENANCE').length),
          },
        ]}
      />

      <DonutChartCard
        title="Asset Allocation Overview"
        subtitle="Demo Preview · Hardware inventory status"
        slices={[
          { label: 'Assigned', value: DEMO_ASSETS.filter((a) => a.status === 'ASSIGNED').length, color: '#2b8bf2' },
          { label: 'In Stock', value: DEMO_ASSETS.filter((a) => a.status === 'IN_STOCK').length, color: '#16a34a' },
          { label: 'Maintenance', value: DEMO_ASSETS.filter((a) => a.status === 'MAINTENANCE').length, color: '#d97706' },
        ]}
        centerLabel="Assets"
      />

      <div className="flex flex-wrap gap-2">
        {(['ALL', 'ASSIGNED', 'IN_STOCK', 'MAINTENANCE'] as const).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`h-[34px] px-3.5 rounded-lg text-[12.5px] font-medium border cursor-pointer ${
              statusFilter === st
                ? 'border-[#2b8bf2] bg-[#f5f8fd] text-[#14161c]'
                : 'border-[#e6e7ea] bg-white text-[#7b7f8a]'
            }`}
          >
            {st === 'ALL' ? 'All Assets' : st.replace('_', ' ')}
          </button>
        ))}
      </div>

      <DataTable rows={rows} columns={columns} getRowKey={(a) => a.id} />
    </div>
  );
}
