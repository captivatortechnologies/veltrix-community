import React, { useState, useRef, useMemo } from 'react';
import ReportPage from '@/components/reports/ReportPage';
import { ReportStatus } from '@/components/reports/ReportStatus';
import { ChevronDown, SlidersHorizontal } from 'lucide-react';
import { Input } from '@/components/shared/Input';
import { Select } from '@/components/shared/Select';
import { useAuditLogsReport } from '@/services/reportsService';
import type { LogFilterOptions } from './types';
import { formatDate } from './utils';

const PAGE_SIZE = 20;

/**
 * Audit Logs Page
 * Displays audit logs with filtering and pagination
 */
const AuditLogsPage: React.FC = () => {
  const query = useAuditLogsReport();

  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState(false);
  const listTop = useRef<HTMLDivElement>(null);
  const moveTo = (next: number) => {
    setPage(next);
    listTop.current?.focus();
    listTop.current?.scrollIntoView?.({ block: 'start' });
  };

  // Filter state
  const [filters, setFilters] = useState<LogFilterOptions>({
    userId: '',
    action: '',
    resourceType: '',
    status: '',
    dateFrom: '',
    dateTo: ''
  });

  // Search term
  const [searchTerm, setSearchTerm] = useState('');

  // Reference to content for export
  const contentRef = useRef<HTMLDivElement>(null);

  // Real audit log data + filter option lists from the API
  const logs = query.data?.logs;
  const users = query.data?.users ?? [];
  const actions = query.data?.actions ?? [];
  const resourceTypes = query.data?.resourceTypes ?? [];

  const filterCount = Object.values(filters).filter(Boolean).length;
  const invalidRange = Boolean(filters.dateFrom && filters.dateTo && filters.dateFrom > filters.dateTo);
  // Local date inputs cover the entire selected day, including its last millisecond.
  const from = filters.dateFrom ? new Date(filters.dateFrom + 'T00:00:00').getTime() : -Infinity;
  const to = filters.dateTo ? new Date(filters.dateTo + 'T23:59:59.999').getTime() : Infinity;
  const filteredLogs = useMemo(() => (logs ?? []).filter(log => {
    // Filter by user
    if (filters.userId && log.userId !== filters.userId) {
      return false;
    }

    // Filter by action
    if (filters.action && log.action !== filters.action) {
      return false;
    }

    // Filter by resource type
    if (filters.resourceType && log.resourceType !== filters.resourceType) {
      return false;
    }

    // Filter by status
    if (filters.status && log.status !== filters.status) {
      return false;
    }

    const time = Date.parse(log.timestamp);
    if (time < from || time > to) return false;
    const term = searchTerm.trim().toLowerCase();
    return !term || [log.userName, log.userId, log.action, log.resourceType, log.resourceName, log.ipAddress, log.details]
      .some(field => field?.toLowerCase().includes(term));
  }), [logs, filters, searchTerm, from, to]);

  const pageCount = Math.max(1, Math.ceil(filteredLogs.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const visibleLogs = filteredLogs.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  // Reset filters
  const resetFilters = () => {
    setPage(1);
    setFilters({
      userId: '',
      action: '',
      resourceType: '',
      status: '',
      dateFrom: '',
      dateTo: ''
    });
    setSearchTerm('');
  };

  const setFilter = (name: keyof LogFilterOptions, value: string) => {
    setPage(1);
    setFilters(prev => ({ ...prev, [name]: value }));
  };

  // Prepare export data
  const getExportData = (): Record<string, unknown>[] => {
    return filteredLogs.map(log => ({
      timestamp: formatDate(log.timestamp),
      userName: log.userName,
      userId: log.userId,
      action: log.action,
      resourceType: log.resourceType,
      resourceName: log.resourceName || '',
      status: log.status,
      ipAddress: log.ipAddress,
      location: log.location || '',
      details: log.details || ''
    }));
  };

  return (
    <ReportPage
      title="Audit Logs"
      exportData={getExportData()}
      contentSelector="#audit-logs-content"
    >
      <div id="audit-logs-content" ref={contentRef}>
        <ReportStatus
          isLoading={query.isLoading}
          isError={query.isError}
          error={query.error}
          onRetry={query.refetch}
          isEmpty={(query.data?.logs.length ?? 0) === 0}
          emptyMessage="No audit activity recorded yet."
        >
          <div className="mb-4 space-y-4 rounded-xl border border-border bg-surface-raised p-4 shadow-sm">
            <div className="flex flex-wrap items-center gap-3">
              <div className="min-w-0 flex-1 basis-60">
                <Input aria-label="Search" type="text" value={searchTerm} placeholder="Search users, resources or IPs"
                  onChange={event => { setPage(1); setSearchTerm(event.target.value); }} />
              </div>
              <button type="button" aria-expanded={expanded} aria-controls="audit-filters" onClick={() => setExpanded(!expanded)}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border px-3 text-sm font-medium hover:bg-surface-hover">
                <SlidersHorizontal size={15} aria-hidden /> Filters{filterCount ? ` (${filterCount})` : ''}
                <ChevronDown size={15} className={expanded ? 'rotate-180' : ''} aria-hidden />
              </button>
              <button type="button" onClick={resetFilters} className="min-h-10 text-sm font-medium text-content-secondary underline underline-offset-2">Reset Filters</button>
            </div>
            <div id="audit-filters" className={expanded ? 'grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-3' : 'hidden'}>
              {/* User filter */}
              <Select
                label="User"
                value={filters.userId}
                onChange={(value) => setFilter('userId', value)}
                placeholder="All Users"
                options={[{ value: '', label: 'All Users' }, ...users.map(user => ({ value: user.id, label: user.name }))]}
              />

              {/* Action filter */}
              <Select
                label="Action"
                value={filters.action}
                onChange={(value) => setFilter('action', value)}
                placeholder="All Actions"
                options={[{ value: '', label: 'All Actions' }, ...actions.map(action => ({ value: action, label: action.charAt(0).toUpperCase() + action.slice(1) }))]}
              />

              {/* Resource Type filter */}
              <Select
                label="Resource Type"
                value={filters.resourceType}
                onChange={(value) => setFilter('resourceType', value)}
                placeholder="All Resource Types"
                options={[{ value: '', label: 'All Resource Types' }, ...resourceTypes.map(type => ({ value: type, label: type.charAt(0).toUpperCase() + type.slice(1) }))]}
              />

              {/* Status filter */}
              <Select
                label="Status"
                value={filters.status}
                onChange={(value) => setFilter('status', value)}
                placeholder="All Statuses"
                options={[
                  { value: '', label: 'All Statuses' },
                  { value: 'success', label: 'Success' },
                  { value: 'warning', label: 'Warning' },
                  { value: 'failure', label: 'Failure' },
                ]}
              />

              {/* Date From filter */}
              <Input
                label="From Date"
                type="date"
                name="dateFrom"
                value={filters.dateFrom}
                onChange={event => setFilter('dateFrom', event.target.value)}
              />

              {/* Date To filter */}
              <Input
                label="To Date"
                type="date"
                name="dateTo"
                value={filters.dateTo}
                onChange={event => setFilter('dateTo', event.target.value)}
              />
            </div>
            {invalidRange && <p role="alert" className="text-sm text-danger">Choose an end date on or after the start date.</p>}
          </div>
          <div ref={listTop} tabIndex={-1} className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm text-content-secondary">
            <span role="status">Showing {filteredLogs.length} {filteredLogs.length === 1 ? 'result' : 'results'}</span>
            {pageCount > 1 && <span>Page {currentPage} of {pageCount}</span>}
          </div>
          {visibleLogs.length ? (
            <ul aria-label="Audit log entries" className="divide-y divide-border rounded-xl border border-border bg-surface-raised shadow-sm">
              {visibleLogs.map(log => (
                <li key={log.id} className="grid min-w-0 gap-3 p-4 text-sm [overflow-wrap:anywhere] sm:grid-cols-2 xl:grid-cols-[1fr_1fr_1.25fr_1fr]">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 font-semibold">
                      <span>{log.action.toUpperCase()}</span>
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                        log.status === 'success' ? 'bg-success-subtle text-success-subtle-foreground' :
                        log.status === 'warning' ? 'bg-warning-subtle text-warning-subtle-foreground' :
                        'bg-danger-subtle text-danger-subtle-foreground'
                      }`}>{log.status.toUpperCase()}</span>
                    </div>
                    <time className="mt-1 block text-xs text-content-secondary" dateTime={log.timestamp}>{formatDate(log.timestamp)}</time>
                  </div>
                  <div>
                    <p className="font-medium">{log.userName}</p>
                    <p className="mt-1 text-xs text-content-secondary">{log.userId}</p>
                  </div>
                  <div>
                    <p className="font-medium">{log.resourceName || log.resourceType}</p>
                    {log.resourceName && <p className="mt-1 text-xs text-content-secondary">{log.resourceType}</p>}
                  </div>
                  <div className="text-content-secondary xl:text-right">
                    <p className="tabular-nums">{log.ipAddress}</p>
                    <p className="mt-1 text-xs">{log.location}</p>
                  </div>
                  {log.details && <p className="rounded-lg bg-surface px-3 py-2 text-sm text-content-secondary sm:col-span-2 xl:col-span-4">{log.details}</p>}
                </li>
              ))}
            </ul>
          ) : !invalidRange && <p className="py-8 text-center text-sm text-content-secondary">No audit logs found</p>}
          {pageCount > 1 && <nav aria-label="Audit log pages" className="mt-4 flex items-center justify-between gap-2 text-sm">
            <button type="button" className="min-h-10 rounded-lg border border-border px-4 disabled:opacity-50" disabled={currentPage === 1} onClick={() => moveTo(currentPage - 1)}>Previous</button>
            <button type="button" className="min-h-10 rounded-lg border border-border px-4 disabled:opacity-50" disabled={currentPage === pageCount} onClick={() => moveTo(currentPage + 1)}>Next</button>
          </nav>}
        </ReportStatus>
      </div>
    </ReportPage>
  );
};

export default AuditLogsPage;
