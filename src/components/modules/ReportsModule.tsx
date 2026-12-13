import React from 'react';
import { Download } from 'lucide-react';
import { DEMO_ASSETS, DEMO_DEPARTMENTS, DEMO_EXPENSES } from '../../demo/demoSeedExpanded';
import type { HrmsStore } from '../../state/useHrmsStore';
import { BarChartCard, DonutChartCard, PageHeader } from '../ui';

export function ReportsModule({ store }: { store: HrmsStore }) {
  const headcountByDept = DEMO_DEPARTMENTS.map((d) => ({
    label: d.name,
    value: d.headcount,
    hint: d.location,
  }));

  const assetDistribution = [
    { label: 'Assigned', value: DEMO_ASSETS.filter((a) => a.status === 'ASSIGNED').length, color: '#2b8bf2' },
    { label: 'In Stock', value: DEMO_ASSETS.filter((a) => a.status === 'IN_STOCK').length, color: '#16a34a' },
    { label: 'Maintenance', value: DEMO_ASSETS.filter((a) => a.status === 'MAINTENANCE').length, color: '#d97706' },
  ];

  const expenseByCategory = DEMO_EXPENSES.map((e) => ({
    label: `${e.category} (${e.employeeName})`,
    value: e.amountInr,
  }));

  const handleExportDemoCsv = () => {
    const lines = ['Department,Code,Location,Headcount', ...DEMO_DEPARTMENTS.map((d) => `${d.name},${d.code},${d.location},${d.headcount}`)];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vetanos-demo-org-report-${store.tenantId}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    store.pushToast('CSV Exported (Demo)', 'Downloaded synthetic department headcount summary.');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`Demo Preview · ${store.tenantId} · Executive Insights`}
        title="Reports & Analytics"
        actions={
          <button
            type="button"
            onClick={handleExportDemoCsv}
            className="h-[40px] px-4 bg-[#2b8bf2] hover:bg-[#1f78dc] text-white text-[13.5px] font-medium inline-flex items-center gap-2 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Export Demo CSV</span>
          </button>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <BarChartCard
          title="Headcount by Department"
          subtitle="Synthetic organization distribution"
          data={headcountByDept}
          unitSuffix=" staff"
        />

        <DonutChartCard
          title="IT Asset Allocation"
          subtitle="Inventory health across offices"
          slices={assetDistribution}
        />
      </div>

      <BarChartCard
        title="Recent Expense Claims (INR)"
        subtitle="Demo reimbursement pipeline"
        data={expenseByCategory}
        unitSuffix=" INR"
      />
    </div>
  );
}
