import React, { useState } from 'react';
import { Building2, ScrollText, ShieldCheck } from 'lucide-react';
import { DEMO_AUDIT_ENTRIES, type DemoAuditEntry } from '../../demo/demoSeedExpanded';
import { ROLE_LABELS } from '../../services/userProfileService';
import { SUPPORTED_ROLES } from '../../rbac';
import type { HrmsStore } from '../../state/useHrmsStore';
import { DataTable, PageHeader, StatusLabel, type DataTableColumn } from '../ui';

export function SettingsModule({ store }: { store: HrmsStore }) {
  const [idPrefix, setIdPrefix] = useState('MC-');
  const [nextSeq, setNextSeq] = useState('1090');

  const auditCols: DataTableColumn<DemoAuditEntry>[] = [
    { key: 'ts', header: 'Timestamp', render: (e) => <span className="tabular-nums text-[#7b7f8a] text-[12.5px]">{e.timestamp}</span> },
    { key: 'actor', header: 'Actor', render: (e) => `${e.actor} (${e.role})` },
    { key: 'action', header: 'Action', render: (e) => <span className="font-medium text-[#14161c]">{e.action}</span> },
    { key: 'target', header: 'Target', render: (e) => <span className="text-[12.5px] text-[#4b5563]">{e.target}</span> },
    { key: 'out', header: 'Outcome', align: 'right', render: (e) => <StatusLabel tone={e.outcome === 'SUCCESS' ? 'ok' : 'warn'}>{e.outcome}</StatusLabel> },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`Demo Preview · ${store.tenantId} · Tenant Configuration`}
        title="Company Settings, Roles & Simulated Audit Log"
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="border border-[#e6e7ea] bg-white p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-[#2b8bf2]" />
            <h3 className="text-[15px] font-medium text-[#14161c] m-0">
              Tenant &amp; Employee ID Sequence (Simulated)
            </h3>
          </div>
          <div className="grid grid-cols-2 gap-3 text-[13px]">
            <div>
              <label htmlFor="demo-id-prefix" className="block text-[12px] text-[#7b7f8a] mb-1">
                Employee ID Prefix
              </label>
              <input
                id="demo-id-prefix"
                type="text"
                value={idPrefix}
                onChange={(e) => setIdPrefix(e.target.value)}
                className="w-full h-[38px] px-3 border border-[#e6e7ea]"
              />
            </div>
            <div>
              <label htmlFor="demo-next-seq" className="block text-[12px] text-[#7b7f8a] mb-1">
                Next Sequence Number
              </label>
              <input
                id="demo-next-seq"
                type="number"
                value={nextSeq}
                onChange={(e) => setNextSeq(e.target.value)}
                className="w-full h-[38px] px-3 border border-[#e6e7ea] tabular-nums"
              />
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              store.pushToast('Settings Saved (Demo)', `Next simulated ID: ${idPrefix}${nextSeq}`)
            }
            className="h-[36px] px-4 bg-[#2b8bf2] hover:bg-[#1f78dc] text-white text-[13px] font-medium cursor-pointer"
          >
            Save Sequence Preview
          </button>
        </div>

        <div className="border border-[#e6e7ea] bg-white p-5 space-y-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#2b8bf2]" />
            <h3 className="text-[15px] font-medium text-[#14161c] m-0">
              Canonical Tenant Roles ({SUPPORTED_ROLES.length})
            </h3>
          </div>
          <div className="flex flex-wrap gap-2">
            {SUPPORTED_ROLES.map((role) => (
              <StatusLabel key={role} tone="muted">
                {ROLE_LABELS[role]} ({role})
              </StatusLabel>
            ))}
          </div>
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <ScrollText className="w-4 h-4 text-[#2b8bf2]" />
          <h3 className="text-[14.5px] font-medium text-[#14161c] m-0">
            Simulated Tenant Audit Trail (Demo Only)
          </h3>
        </div>
        <DataTable rows={DEMO_AUDIT_ENTRIES} columns={auditCols} getRowKey={(e) => e.id} />
      </div>
    </div>
  );
}
