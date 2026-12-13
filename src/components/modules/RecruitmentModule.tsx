import React, { useState } from 'react';
import {
  DEMO_CANDIDATES,
  DEMO_REQUISITIONS,
  type DemoCandidate,
  type DemoJobRequisition,
} from '../../demo/demoSeedExpanded';
import type { HrmsStore } from '../../state/useHrmsStore';
import { DataTable, KpiStrip, PageHeader, StatusLabel, type DataTableColumn } from '../ui';

const NEXT_STAGE: Record<DemoCandidate['stage'], DemoCandidate['stage']> = {
  SCREENING: 'TECHNICAL',
  TECHNICAL: 'HR_ROUND',
  HR_ROUND: 'OFFERED',
  OFFERED: 'OFFERED',
};

export function RecruitmentModule({ store }: { store: HrmsStore }) {
  const [candidates, setCandidates] = useState<DemoCandidate[]>([...DEMO_CANDIDATES]);

  const advanceCandidate = (id: string) => {
    setCandidates((prev) =>
      prev.map((c) => (c.id === id ? { ...c, stage: NEXT_STAGE[c.stage] } : c))
    );
    store.pushToast('Pipeline Updated (Demo)', 'Candidate moved to next interview stage.');
  };

  const reqCols: DataTableColumn<DemoJobRequisition>[] = [
    {
      key: 'title',
      header: 'Requisition',
      render: (r) => (
        <div>
          <div className="font-medium text-[#14161c]">{r.title}</div>
          <div className="text-[12px] text-[#7b7f8a]">{r.id} · {r.department}</div>
        </div>
      ),
    },
    { key: 'loc', header: 'Location', render: (r) => r.location },
    { key: 'hm', header: 'Hiring Manager', render: (r) => r.hiringManager },
    { key: 'apps', header: 'Applicants', align: 'right', render: (r) => <span className="tabular-nums">{r.applicants}</span> },
    { key: 'stage', header: 'Status', align: 'right', render: (r) => <StatusLabel tone={r.stage === 'OFFER_EXTENDED' ? 'ok' : 'warn'}>{r.stage}</StatusLabel> },
  ];

  const canCols: DataTableColumn<DemoCandidate>[] = [
    { key: 'name', header: 'Candidate', render: (c) => <span className="font-medium text-[#14161c]">{c.name}</span> },
    { key: 'role', header: 'Target Role', render: (c) => c.role },
    { key: 'exp', header: 'Experience', render: (c) => <span className="tabular-nums">{c.experienceYears} yrs</span> },
    { key: 'stage', header: 'Stage', render: (c) => <StatusLabel tone={c.stage === 'OFFERED' ? 'ok' : 'muted'}>{c.stage}</StatusLabel> },
    {
      key: 'act',
      header: 'Action',
      align: 'right',
      render: (c) =>
        c.stage !== 'OFFERED' ? (
          <button
            type="button"
            onClick={() => advanceCandidate(c.id)}
            className="h-[30px] px-2.5 border border-[#e6e7ea] hover:border-[#2b8bf2] text-[12px] font-medium text-[#14161c] cursor-pointer"
          >
            Advance Stage
          </button>
        ) : (
          <span className="text-[12px] text-[#15803d] font-medium">Offer Ready</span>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`Demo Preview · ${store.tenantId} · Talent Acquisition`}
        title="Recruitment & Candidate Pipeline"
      />

      <KpiStrip
        items={[
          { id: 'rec-reqs', label: 'Open Requisitions', value: String(DEMO_REQUISITIONS.length) },
          { id: 'rec-cands', label: 'Active Candidates', value: String(candidates.length) },
          { id: 'rec-offers', label: 'Offers Extended', value: String(candidates.filter((c) => c.stage === 'OFFERED').length) },
        ]}
      />

      <div className="space-y-2">
        <h3 className="text-[14.5px] font-medium text-[#14161c] m-0">Open Requisitions</h3>
        <DataTable rows={DEMO_REQUISITIONS} columns={reqCols} getRowKey={(r) => r.id} />
      </div>

      <div className="space-y-2">
        <h3 className="text-[14.5px] font-medium text-[#14161c] m-0">Candidate Pipeline</h3>
        <DataTable rows={candidates} columns={canCols} getRowKey={(c) => c.id} />
      </div>
    </div>
  );
}
