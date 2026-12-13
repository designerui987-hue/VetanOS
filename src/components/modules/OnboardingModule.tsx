import React, { useState } from 'react';
import { CheckCircle2, ClipboardList, Clock } from 'lucide-react';
import { DEMO_ONBOARDING_TASKS, type DemoOnboardingTask } from '../../demo/demoSeedExpanded';
import type { HrmsStore } from '../../state/useHrmsStore';
import {
  DataTable,
  KpiStrip,
  PageHeader,
  ProgressListCard,
  StatusLabel,
  type DataTableColumn,
} from '../ui';

export function OnboardingModule({ store }: { store: HrmsStore }) {
  const [tasks, setTasks] = useState<DemoOnboardingTask[]>([...DEMO_ONBOARDING_TASKS]);

  const toggleTask = (id: string) => {
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, completed: !t.completed } : t)));
    store.pushToast('Demo Checklist Updated', 'Simulated onboarding task state saved locally.');
  };

  const completedCount = tasks.filter((t) => t.completed).length;

  const columns: DataTableColumn<DemoOnboardingTask>[] = [
    {
      key: 'emp',
      header: 'New Hire',
      render: (t) => (
        <div>
          <div className="font-medium text-[#14161c]">{t.employeeName}</div>
          <div className="text-[12px] text-[#7b7f8a] tabular-nums">
            {t.employeeId} · {t.department}
          </div>
        </div>
      ),
    },
    { key: 'item', header: 'Checklist Task', render: (t) => t.checklistItem },
    {
      key: 'owner',
      header: 'Owner',
      render: (t) => <StatusLabel tone="muted">{t.owner}</StatusLabel>,
    },
    {
      key: 'doj',
      header: 'Joining Date',
      render: (t) => <span className="tabular-nums text-[#4b5563]">{t.joiningDate}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      align: 'right',
      render: (t) => (
        <button
          type="button"
          onClick={() => toggleTask(t.id)}
          className="cursor-pointer inline-flex items-center gap-1.5"
        >
          <StatusLabel tone={t.completed ? 'ok' : 'warn'}>
            {t.completed ? 'COMPLETED' : 'PENDING'}
          </StatusLabel>
        </button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`Demo Preview · ${store.tenantId} · New Hire Readiness`}
        title="Employee Onboarding"
      />
      <KpiStrip
        items={[
          {
            id: 'onb-total',
            label: 'Total Checklist Tasks',
            icon: <ClipboardList className="w-4 h-4" />,
            iconTone: 'accent',
            value: String(tasks.length),
          },
          {
            id: 'onb-done',
            label: 'Completed Tasks',
            icon: <CheckCircle2 className="w-4 h-4" />,
            iconTone: 'ok',
            value: String(completedCount),
          },
          {
            id: 'onb-pend',
            label: 'Pending Tasks',
            icon: <Clock className="w-4 h-4" />,
            iconTone: 'warn',
            value: String(tasks.length - completedCount),
          },
        ]}
      />
      <ProgressListCard
        title="Onboarding Completion"
        subtitle="Demo Preview · Click any status badge below to toggle task completion"
        items={[
          {
            id: 'overall-onb',
            label: 'Overall New Hire Readiness',
            valueText: `${completedCount} / ${tasks.length} tasks`,
            percent: tasks.length > 0 ? (completedCount / tasks.length) * 100 : 0,
            color: '#16a34a',
          },
        ]}
      />
      <DataTable rows={tasks} columns={columns} getRowKey={(t) => t.id} />
    </div>
  );
}
