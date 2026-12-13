import React, { useState } from 'react';
import { DEMO_ASSETS, type DemoAssetItem } from '../../demo/demoSeedExpanded';
import type { HrmsStore } from '../../state/useHrmsStore';
import { DataTable, KpiStrip, PageHeader, StatusLabel, type DataTableColumn } from '../ui';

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
          { id: 'total-assets', label: 'Total Assets', value: String(DEMO_ASSETS.length) },
          { id: 'assigned-assets', label: 'Assigned', value: String(DEMO_ASSETS.filter((a) => a.status === 'ASSIGNED').length) },
          { id: 'maint-assets', label: 'In Maintenance', value: String(DEMO_ASSETS.filter((a) => a.status === 'MAINTENANCE').length) },
        ]}
      />

      <div className="flex flex-wrap gap-2">
        {(['ALL', 'ASSIGNED', 'IN_STOCK', 'MAINTENANCE'] as const).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`h-[34px] px-3.5 text-[12.5px] font-medium border cursor-pointer ${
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
