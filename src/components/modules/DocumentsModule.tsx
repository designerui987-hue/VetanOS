import React, { useState } from 'react';
import { CheckCircle2, Clock, FileText } from 'lucide-react';
import { DEMO_DOCUMENTS, type DemoEmployeeDoc } from '../../demo/demoSeedExpanded';
import type { HrmsStore } from '../../state/useHrmsStore';
import { DataTable, KpiStrip, PageHeader, StatusLabel, type DataTableColumn } from '../ui';

export function DocumentsModule({ store }: { store: HrmsStore }) {
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | DemoEmployeeDoc['category']>('ALL');

  const scopedDocuments = store.isEmployeeSelfService
    ? DEMO_DOCUMENTS.filter(
        (d) => d.ownerName === store.persona.name || d.category === 'POLICY'
      )
    : DEMO_DOCUMENTS;

  const rows = scopedDocuments.filter(
    (d) => categoryFilter === 'ALL' || d.category === categoryFilter
  );

  const columns: DataTableColumn<DemoEmployeeDoc>[] = [
    { key: 'title', header: 'Document Title', render: (d) => <span className="font-medium text-[#14161c]">{d.title}</span> },
    { key: 'cat', header: 'Category', render: (d) => <StatusLabel tone="muted">{d.category}</StatusLabel> },
    { key: 'owner', header: 'Owner / Scope', render: (d) => d.ownerName },
    { key: 'updated', header: 'Updated', render: (d) => <span className="tabular-nums text-[#7b7f8a]">{d.updatedDate}</span> },
    {
      key: 'verified',
      header: 'Verification',
      align: 'right',
      render: (d) => (
        <StatusLabel tone={d.verified ? 'ok' : 'warn'}>
          {d.verified ? 'VERIFIED' : 'PENDING KYC'}
        </StatusLabel>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={
          store.isEmployeeSelfService
            ? `Demo Preview · Self-Service · Personal & Policy Documents`
            : `Demo Preview · ${store.tenantId} · Policy & Employee Vault`
        }
        title={store.isEmployeeSelfService ? 'My Documents' : 'Employee Documents'}
      />

      <KpiStrip
        items={[
          {
            id: 'total-docs',
            label: 'Total Documents',
            icon: <FileText className="w-4 h-4" />,
            iconTone: 'accent',
            value: String(scopedDocuments.length),
          },
          {
            id: 'verified-docs',
            label: 'Verified',
            icon: <CheckCircle2 className="w-4 h-4" />,
            iconTone: 'ok',
            value: String(scopedDocuments.filter((d) => d.verified).length),
          },
          {
            id: 'pending-docs',
            label: 'Pending Review',
            icon: <Clock className="w-4 h-4" />,
            iconTone: 'warn',
            value: String(scopedDocuments.filter((d) => !d.verified).length),
          },
        ]}
      />

      <div className="flex flex-wrap gap-2">
        {(['ALL', 'POLICY', 'OFFER_LETTER', 'TAX_FORM', 'KYC'] as const).map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategoryFilter(cat)}
            className={`h-[34px] px-3.5 text-[12.5px] font-medium border cursor-pointer ${
              categoryFilter === cat
                ? 'border-[#2b8bf2] bg-[#f5f8fd] text-[#14161c]'
                : 'border-[#e6e7ea] bg-white text-[#7b7f8a]'
            }`}
          >
            {cat === 'ALL' ? 'All Categories' : cat.replace('_', ' ')}
          </button>
        ))}
      </div>

      <DataTable rows={rows} columns={columns} getRowKey={(d) => d.id} />
    </div>
  );
}
