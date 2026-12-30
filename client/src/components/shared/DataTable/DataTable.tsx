import { useIsBelowMd } from '../../../hooks/useMediaQuery';
import { useCallback, type ReactNode } from 'react';
import { EmptyState } from '../EmptyState';
import { DataTableHeaderCell } from './DataTableHeaderCell';
import { DataTableRow } from './DataTableRow';
import { DataTableSkeletonRow } from './DataTableSkeletonRow';
import { DataTablePagination } from './DataTablePagination';
import type { DataTableProps, DataTableSort } from './types';

const DEFAULT_SKELETON_ROW_COUNT = 5;

/**
 * DataTable
 *
 * The shared, server-driven data table primitive: columns describe how to render/sort each
 * field, and `data`/`sort`/`pagination` are simple snapshots of server state — this component
 * never sorts, paginates, or filters on its own. It only renders what it's given and reports
 * user intent back through `onSortChange` / `onPageChange` / `onRowClick`.
 *
 * Purely presentational: no services, routing, or app-level state — compose it from a
 * feature/page component that owns the actual data fetching.
 *
 * @example
 * <DataTable
 *   columns={[
 *     { key: 'name', header: 'Name', sortable: true },
 *     { key: 'status', header: 'Status', render: (row) => <Badge>{row.status}</Badge> },
 *   ]}
 *   data={vendors}
 *   rowKey={(row) => row.id}
 *   sort={sort}
 *   onSortChange={setSort}
 *   pagination={{ page, pageSize: 20, total }}
 *   onPageChange={setPage}
 *   onRowClick={(row) => navigate(`/vendors/${row.id}`)}
 *   rowActions={(row) => <Button size="sm" variant="ghost">Edit</Button>}
 * />
 */
export function DataTable<T>({
  columns,
  data,
  rowKey,
  isLoading = false,
  emptyState,
  sort,
  onSortChange,
  pagination,
  onPageChange,
  onRowClick,
  rowActions,
  className = '',
}: DataTableProps<T>) {
  const compact = useIsBelowMd();
  const columnCount = columns.length + (rowActions ? 1 : 0);
  const showEmptyState = !isLoading && data.length === 0;
  const skeletonRowCount = pagination?.pageSize ?? DEFAULT_SKELETON_ROW_COUNT;

  const handleSort = useCallback(
    (field: string) => {
      if (!onSortChange) return;
      const isActive = sort?.field === field;
      const nextOrder: DataTableSort['order'] = isActive && sort?.order === 'asc' ? 'desc' : 'asc';
      onSortChange({ field, order: nextOrder });
    },
    [sort, onSortChange]
  );

  if (compact) {
    // An explicit details action replaces the desktop row's decorative chevron.
    const fields = columns.filter(column => !(onRowClick && column.key === 'chevron' && !column.header));
    const sortable = columns.filter(column => column.sortable);
    return (
      <div className={`min-w-0 space-y-3 ${className}`}>
        {!!sortable.length && onSortChange && (
          <div role="group" aria-label="Sort records" className="flex flex-wrap items-center gap-2 text-sm">
            <span>Sort by</span>
            {sortable.map(column => (
              <button type="button" key={column.key} onClick={() => handleSort(column.key)}
                aria-pressed={sort?.field === column.key}
                className="min-h-10 rounded-lg border border-border px-3 aria-pressed:bg-primary-subtle aria-pressed:text-primary-subtle-foreground">
                {column.header}
                {sort?.field === column.key && <span>{sort.order === 'asc' ? ' ↑' : ' ↓'}<span className="sr-only">{sort.order === 'asc' ? ' Ascending' : ' Descending'}</span></span>}
              </button>
            ))}
          </div>
        )}
        {isLoading ? <p role="status" className="py-4 text-sm">Loading…</p> : showEmptyState ? (
          <EmptyState icon={emptyState?.icon} title={emptyState?.title ?? 'No data'}
            description={emptyState?.description} action={emptyState?.action} />
        ) : (
          <ul className="space-y-3">
            {data.map((row, index) => (
              <li key={rowKey(row)} className="min-w-0 rounded-xl border border-border bg-surface-raised p-4 text-sm [overflow-wrap:anywhere]">
                <dl className="space-y-3">
                  {fields.map(column => (
                    <div key={column.key} className="flex min-w-0 flex-wrap items-start justify-between gap-1.5">
                      <dt className="text-xs font-medium text-content-secondary">{column.header}</dt>
                      <dd className="min-w-0 max-w-full [&_button]:max-w-full [&_code]:whitespace-pre-wrap">
                        {column.render ? column.render(row) : (row as Record<string, ReactNode>)[column.key]}
                      </dd>
                    </div>
                  ))}
                </dl>
                {(rowActions || onRowClick) && (
                  <div className="mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-border pt-3">
                    {onRowClick && <button type="button" className="min-h-10 rounded-lg border border-border px-3 font-medium hover:bg-surface-hover"
                      onClick={() => onRowClick(row)}>View details<span className="sr-only"> for record {index + 1}</span></button>}
                    {rowActions?.(row)}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {pagination && <DataTablePagination pagination={pagination} onPageChange={onPageChange} />}
      </div>
    );
  }

  return (
    <div className={`w-full ${className}`}>
      {isLoading && (
        <span className="sr-only" role="status">
          Loading…
        </span>
      )}

      <div className="overflow-x-auto rounded-lg border border-border bg-surface-raised">
        <table className="w-full min-w-full divide-y divide-border text-left" aria-busy={isLoading || undefined}>
          <thead className="bg-surface-hover">
            <tr>
              {columns.map((column) => (
                <DataTableHeaderCell
                  key={column.key}
                  column={column}
                  sort={sort}
                  onSort={onSortChange ? handleSort : undefined}
                />
              ))}
              {rowActions && (
                <th scope="col" className="px-4 py-3">
                  <span className="sr-only">Actions</span>
                </th>
              )}
            </tr>
          </thead>

          <tbody className="divide-y divide-border">
            {isLoading &&
              Array.from({ length: skeletonRowCount }).map((_, index) => (
                <DataTableSkeletonRow key={index} columnCount={columnCount} />
              ))}

            {showEmptyState && (
              <tr>
                <td colSpan={Math.max(columnCount, 1)}>
                  <EmptyState
                    icon={emptyState?.icon}
                    title={emptyState?.title ?? 'No data'}
                    description={emptyState?.description}
                    action={emptyState?.action}
                  />
                </td>
              </tr>
            )}

            {!isLoading &&
              !showEmptyState &&
              data.map((row) => (
                <DataTableRow
                  key={rowKey(row)}
                  row={row}
                  columns={columns}
                  onRowClick={onRowClick}
                  rowActions={rowActions}
                />
              ))}
          </tbody>
        </table>
      </div>

      {pagination && <DataTablePagination pagination={pagination} onPageChange={onPageChange} />}
    </div>
  );
}

DataTable.displayName = 'DataTable';

export default DataTable;
