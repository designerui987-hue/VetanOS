import React, { useState } from 'react';
import { Clock, IndianRupee, Receipt } from 'lucide-react';
import { DEMO_EXPENSES, type DemoExpenseClaim } from '../../demo/demoSeedExpanded';
import type { HrmsStore } from '../../state/useHrmsStore';
import {
  BarChartCard,
  DataTable,
  KpiStrip,
  PageHeader,
  StatusLabel,
  type DataTableColumn,
} from '../ui';

export function ExpensesModule({ store }: { store: HrmsStore }) {
  const [claims, setClaims] = useState<DemoExpenseClaim[]>([...DEMO_EXPENSES]);

  const decideClaim = (id: string, status: 'APPROVED' | 'REJECTED') => {
    setClaims((prev) => prev.map((c) => (c.id === id ? { ...c, status } : c)));
    store.pushToast(`Expense ${status} (Demo)`, `Claim ${id} marked ${status} locally.`);
  };

  const pendingTotal = claims
    .filter((c) => c.status === 'PENDING')
    .reduce((sum, c) => sum + c.amountInr, 0);

  const columns: DataTableColumn<DemoExpenseClaim>[] = [
    {
      key: 'emp',
      header: 'Claimant',
      render: (c) => (
        <div>
          <div className="font-medium text-[#14161c]">{c.employeeName}</div>
          <div className="text-[12px] text-[#7b7f8a] tabular-nums">{c.id} · {c.submittedDate}</div>
        </div>
      ),
    },
    { key: 'cat', header: 'Category', render: (c) => <StatusLabel tone="muted">{c.category}</StatusLabel> },
    { key: 'desc', header: 'Description', render: (c) => c.description },
    {
      key: 'amt',
      header: 'Amount',
      align: 'right',
      render: (c) => <span className="font-medium tabular-nums">₹{c.amountInr.toLocaleString('en-IN')}</span>,
    },
    {
      key: 'status',
      header: 'Status / Action',
      align: 'right',
      render: (c) =>
        c.status === 'PENDING' ? (
          <div className="inline-flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => decideClaim(c.id, 'APPROVED')}
              className="h-[28px] px-2.5 rounded-lg border border-[#e6e7ea] hover:border-[#15803d] text-[12px] font-medium text-[#15803d] cursor-pointer"
            >
              Approve
            </button>
            <button
              type="button"
              onClick={() => decideClaim(c.id, 'REJECTED')}
              className="h-[28px] px-2.5 rounded-lg border border-[#e6e7ea] hover:border-[#dc2626] text-[12px] font-medium text-[#dc2626] cursor-pointer"
            >
              Reject
            </button>
          </div>
        ) : (
          <StatusLabel tone={c.status === 'APPROVED' ? 'ok' : 'danger'}>{c.status}</StatusLabel>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`Demo Preview · ${store.tenantId} · Reimbursements`}
        title="Expense Management"
      />

      <KpiStrip
        items={[
          {
            id: 'total-claims',
            label: 'Total Claims',
            icon: <Receipt className="w-4 h-4" />,
            iconTone: 'accent',
            value: String(claims.length),
          },
          {
            id: 'pending-claims',
            label: 'Pending Approval',
            icon: <Clock className="w-4 h-4" />,
            iconTone: 'warn',
            value: `₹${pendingTotal.toLocaleString('en-IN')}`,
          },
          {
            id: 'approved-claims',
            label: 'Approved Claims',
            icon: <IndianRupee className="w-4 h-4" />,
            iconTone: 'ok',
            value: String(claims.filter((c) => c.status === 'APPROVED').length),
          },
        ]}
      />

      <BarChartCard
        title="Expense Claims by Category (INR)"
        subtitle="Demo Preview · Submitted reimbursement breakdown"
        data={Array.from(new Set(claims.map((c) => c.category))).map((cat) => ({
          label: cat,
          value: claims
            .filter((c) => c.category === cat)
            .reduce((s, c) => s + c.amountInr, 0),
        }))}
      />

      <DataTable rows={claims} columns={columns} getRowKey={(c) => c.id} />
    </div>
  );
}
