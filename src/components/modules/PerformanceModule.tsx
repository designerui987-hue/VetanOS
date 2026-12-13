import React from 'react';
import { Award, Target, TrendingUp } from 'lucide-react';
import { DEMO_GOALS, type DemoGoalOkr } from '../../demo/demoSeedExpanded';
import type { HrmsStore } from '../../state/useHrmsStore';
import {
  DataTable,
  KpiStrip,
  PageHeader,
  ProgressListCard,
  StatusLabel,
  type DataTableColumn,
} from '../ui';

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
          {
            id: 'perf-okrs',
            label: 'Active OKRs',
            icon: <Target className="w-4 h-4" />,
            iconTone: 'accent',
            value: String(DEMO_GOALS.length),
          },
          {
            id: 'perf-avg',
            label: 'Average Completion',
            icon: <TrendingUp className="w-4 h-4" />,
            iconTone: 'ok',
            value: `${avgProgress}%`,
          },
          {
            id: 'perf-cycle',
            label: 'Review Cycle',
            icon: <Award className="w-4 h-4" />,
            iconTone: 'neutral',
            value: 'Q4 2026',
          },
        ]}
      />

      <ProgressListCard
        title="Goal Completion by Employee"
        subtitle="Demo Preview · Active review cycle progress"
        items={DEMO_GOALS.map((g) => ({
          id: g.id,
          label: `${g.employeeName} — ${g.objective}`,
          valueText: `${g.progressPct}%`,
          percent: g.progressPct,
          hint: `${g.department} · ${g.rating}`,
          color: g.rating === 'EXCEEDS' ? '#16a34a' : '#2b8bf2',
        }))}
      />

      <DataTable rows={DEMO_GOALS} columns={columns} getRowKey={(g) => g.id} />
    </div>
  );
}
