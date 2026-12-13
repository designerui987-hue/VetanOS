import React from 'react';
import { DEMO_GOALS, type DemoGoalOkr } from '../../demo/demoSeedExpanded';
import type { HrmsStore } from '../../state/useHrmsStore';
import { DataTable, KpiStrip, PageHeader, StatusLabel, type DataTableColumn } from '../ui';

export function PerformanceModule({ store }: { store: HrmsStore }) {
  const avgProgress = Math.round(
    DEMO_GOALS.reduce((sum, g) => sum + g.progressPct, 0) / Math.max(1, DEMO_GOALS.length)
  );

  const columns: DataTableColumn<DemoGoalOkr>[] = [
    {
      key: 'emp',
      header: 'Employee',
      render: (g) => (
        <div>
          <div className="font-medium text-[#14161c]">{g.employeeName}</div>
          <div className="text-[12px] text-[#7b7f8a]">{g.department}</div>
        </div>
      ),
    },
    { key: 'obj', header: 'Objective (OKR)', render: (g) => g.objective },
    { key: 'cycle', header: 'Cycle', render: (g) => <span className="tabular-nums">{g.cycle}</span> },
    {
      key: 'prog',
      header: 'Progress',
      render: (g) => (
        <div className="w-[120px] space-y-1">
          <div className="text-[12px] tabular-nums text-[#14161c]">{g.progressPct}%</div>
          <div className="h-[6px] bg-[#f1f3f5]">
            <div className="h-full bg-[#2b8bf2]" style={{ width: `${g.progressPct}%` }} />
          </div>
        </div>
      ),
    },
    {
      key: 'rating',
      header: 'Calibration',
      align: 'right',
      render: (g) => (
        <StatusLabel tone={g.rating === 'EXCEEDS' ? 'ok' : 'muted'}>{g.rating}</StatusLabel>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`Demo Preview · ${store.tenantId} · Appraisals & OKRs`}
        title="Performance Management"
      />

      <KpiStrip
        items={[
          { id: 'perf-okrs', label: 'Active OKRs', value: String(DEMO_GOALS.length) },
          { id: 'perf-avg', label: 'Average Completion', value: `${avgProgress}%` },
          { id: 'perf-cycle', label: 'Review Cycle', value: 'Q4 2026' },
        ]}
      />

      <DataTable rows={DEMO_GOALS} columns={columns} getRowKey={(g) => g.id} />
    </div>
  );
}
