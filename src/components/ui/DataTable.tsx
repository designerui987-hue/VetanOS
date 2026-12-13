import React from 'react';
import { EmptyState } from './EmptyState';

export interface DataTableColumn<T> {
  key: string;
  header: string;
  align?: 'left' | 'right';
  className?: string;
  render: (row: T) => React.ReactNode;
}

interface DataTableProps<T> {
  rows: readonly T[];
  columns: readonly DataTableColumn<T>[];
  getRowKey: (row: T) => string;
  onRowClick?: (row: T) => void;
  emptyMessage?: string;
  minWidthClassName?: string;
}

export function DataTable<T>({
  rows,
  columns,
  getRowKey,
  onRowClick,
  emptyMessage = 'No matching records found.',
  minWidthClassName = 'min-w-[680px]',
}: DataTableProps<T>) {
  if (rows.length === 0) {
    return <EmptyState message={emptyMessage} />;
  }

  return (
    <div className="rounded-xl border border-[#e6e7ea] bg-white shadow-[var(--shadow-card)] overflow-hidden">
      <div className="overflow-x-auto">
      <table className={`w-full border-collapse text-left ${minWidthClassName}`}>
        <thead>
          <tr className="border-b border-[#e6e7ea] bg-[#fafbfc] text-[12px] font-medium text-[#7b7f8a]">
            {columns.map((col) => (
              <th
                key={col.key}
                className={`py-3 px-4 ${col.align === 'right' ? 'text-right' : 'text-left'} ${
                  col.className ?? ''
                }`}
              >
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[#e6e7ea] text-[13.5px]">
          {rows.map((row) => (
            <tr
              key={getRowKey(row)}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              className={
                onRowClick
                  ? 'hover:bg-[#f5f8fd] cursor-pointer transition-colors'
                  : 'hover:bg-[#fafbfc]'
              }
            >
              {columns.map((col) => (
                <td
                  key={col.key}
                  className={`py-3 px-4 ${col.align === 'right' ? 'text-right' : 'text-left'} ${
                    col.className ?? ''
                  }`}
                >
                  {col.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </div>
  );
}
