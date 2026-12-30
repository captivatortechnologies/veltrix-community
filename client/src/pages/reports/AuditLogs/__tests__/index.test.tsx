import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AuditLogsPage from '../index';
import { useAuditLogsReport, type AuditLogsReportResponse } from '@/services/reportsService';
import { ToastProvider } from '@/components/shared/Toast';

vi.mock('@/services/reportsService', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useAuditLogsReport: vi.fn(),
}));

const mockedUseReport = useAuditLogsReport as unknown as ReturnType<typeof vi.fn>;

const fixture: AuditLogsReportResponse = {
  logs: [
    {
      id: 'log-1',
      timestamp: '2026-01-01T00:00:00.000Z',
      userId: 'user-1',
      userName: 'Ada Lovelace',
      action: 'login',
      resourceType: 'session',
      status: 'success',
      ipAddress: '10.0.0.1',
      userAgent: 'test-agent',
    },
    {
      id: 'log-2',
      timestamp: '2026-01-02T18:40:00',
      userId: 'user-2',
      userName: 'Bob',
      action: 'delete',
      resourceType: 'apiKey',
      status: 'failure',
      ipAddress: '10.0.0.2',
      userAgent: 'test-agent',
    },
  ],
  users: [{ id: 'user-1', name: 'Ada Lovelace' }, { id: 'user-2', name: 'Bob' }],
  actions: ['login', 'delete'],
  resourceTypes: ['session', 'apiKey'],
};

const renderPage = () =>
  render(
    <ToastProvider>
      <AuditLogsPage />
    </ToastProvider>,
  );

describe('AuditLogsPage', () => {
  beforeEach(() => vi.clearAllMocks());

  it('shows a loading state while the report is in flight', () => {
    mockedUseReport.mockReturnValue({ data: undefined, isLoading: true, isError: false, error: null, refetch: vi.fn() });
    renderPage();
    expect(screen.getByText('Loading report…')).toBeInTheDocument();
  });

  it('renders the audit log rows once the report resolves', () => {
    mockedUseReport.mockReturnValue({ data: fixture, isLoading: false, isError: false, error: null, refetch: vi.fn() });
    renderPage();

    expect(screen.getByText('Ada Lovelace')).toBeInTheDocument();
    expect(screen.getByText('Bob')).toBeInTheDocument();
    expect(screen.getByText('LOGIN')).toBeInTheDocument();
    expect(screen.getByText('Showing 2 results')).toBeInTheDocument();
  });

  it('filters the visible rows by the search box', async () => {
    mockedUseReport.mockReturnValue({ data: fixture, isLoading: false, isError: false, error: null, refetch: vi.fn() });
    renderPage();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText('Search'), 'Bob');

    expect(screen.getByText('Showing 1 result')).toBeInTheDocument();
    expect(screen.getByText('Bob')).toBeInTheDocument();
    expect(screen.queryByText('Ada Lovelace')).not.toBeInTheDocument();
  });

  it('resets filters via the Reset Filters button', async () => {
    mockedUseReport.mockReturnValue({ data: fixture, isLoading: false, isError: false, error: null, refetch: vi.fn() });
    renderPage();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText('Search'), 'Bob');
    expect(screen.getByText('Showing 1 result')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Reset Filters' }));
    expect(screen.getByText('Showing 2 results')).toBeInTheDocument();
    expect(screen.getByLabelText('Search')).toHaveValue('');
  });

  it('includes the entire end date and flags reversed dates', async () => {
    mockedUseReport.mockReturnValue({ data: fixture, isLoading: false, isError: false });
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Filters' }));
    fireEvent.change(screen.getByLabelText('To Date'), { target: { value: '2026-01-02' } });
    expect(screen.getByText('Bob')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('From Date'), { target: { value: '2026-01-03' } });
    expect(screen.getByRole('alert')).toHaveTextContent('Choose an end date');
    expect(screen.queryByText('Bob')).not.toBeInTheDocument();
  });

  it('resets pagination when the search changes', async () => {
    const logs = Array.from({ length: 21 }, (_, i) => ({ ...fixture.logs[0], id: String(i), userName: 'Person ' + i }));
    mockedUseReport.mockReturnValue({ data: { ...fixture, logs }, isLoading: false, isError: false });
    renderPage();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Person 20')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Search'), 'Person 0');
    expect(screen.getByText('Person 0')).toBeInTheDocument();
    expect(screen.queryByText('Person 20')).not.toBeInTheDocument();
    await user.clear(screen.getByLabelText('Search'));
    expect(screen.getByText('Page 1 of 2')).toBeInTheDocument();
  });

  it('shows the empty state when there are no logs', () => {
    mockedUseReport.mockReturnValue({
      data: { logs: [], users: [], actions: [], resourceTypes: [] },
      isLoading: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    });
    renderPage();
    expect(screen.getByText('No audit activity recorded yet.')).toBeInTheDocument();
  });
});
