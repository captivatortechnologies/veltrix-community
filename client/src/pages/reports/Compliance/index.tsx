import { useSearchParams } from 'react-router-dom';
import { Modal } from '@/components/shared/Modal/Modal';
import React, { useState, useRef } from 'react';
import ReportPage from '@/components/reports/ReportPage';
import { ReportStatus } from '@/components/reports/ReportStatus';
import { useComplianceReport } from '@/services/reportsService';
import { formatDate, getStatusColorClass, getScoreColorClass, filterControls, prepareFrameworksExportData, prepareControlsExportData } from './utils';
import {
  Chart as ChartJS,
  ArcElement,
  Tooltip,
  Legend,
  CategoryScale,
  LinearScale,
  BarElement,
  Title,
  PointElement,
  LineElement,
  RadialLinearScale
} from 'chart.js';
import { Doughnut, Bar, Radar } from 'react-chartjs-2';

// Register Chart.js components
ChartJS.register(
  ArcElement,
  CategoryScale,
  LinearScale,
  BarElement,
  PointElement,
  LineElement,
  RadialLinearScale,
  Title,
  Tooltip,
  Legend
);

/**
 * Compliance Dashboard Page
 * Displays compliance frameworks and their controls
 */
const CompliancePage: React.FC = () => {
  const query = useComplianceReport();
  const [params, setParams] = useSearchParams();
  const frameworkParam = params.get('framework');
  const setSelectedFramework = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set('framework', id);
    else next.delete('framework');
    setParams(next, { replace: true });
  };
  const [openControlId, setOpenControlId] = useState<string | null>(null);
  const [showCharts, setShowCharts] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [compliance, setCompliance] = useState<'all' | 'compliant' | 'non-compliant'>('all');

  // Reference to content for export
  const contentRef = useRef<HTMLDivElement>(null);

  // Real data from the API. Fall back to empty arrays while loading/erroring so
  // filtering/derivations below can run unconditionally on every render (stable
  // hook order) — ReportStatus takes over rendering the loading/error UI instead.
  const { frameworks: frameworksData, controls: controlsDataList } = query.data ?? { frameworks: [], controls: [] };

  const selectedFramework = frameworksData.find(item =>
    item.id === frameworkParam || item.name === frameworkParam
  )?.id ?? null;
  const filtering = Boolean(selectedFramework || searchTerm.trim() || compliance !== 'all');
  const openControl = controlsDataList.find(item => item.id === openControlId);

  // Filter controls based on selected framework and search term
  const filteredControls = filterControls(
    controlsDataList,
    selectedFramework,
    searchTerm.trim(),
    compliance
  );

  // Prepare export data based on what's currently visible
  const getExportData = (): Record<string, unknown>[] => {
    if (filtering) {
      return prepareControlsExportData(filteredControls, frameworksData);
    } else {
      return prepareFrameworksExportData(frameworksData);
    }
  };

  // Prepare data for compliance status chart
  const complianceStatusData = {
    labels: ['Compliant', 'Partially Compliant', 'Non-Compliant', 'Not Applicable'],
    datasets: [
      {
        data: [
          frameworksData.filter(f => f.status === 'Compliant').length,
          frameworksData.filter(f => f.status === 'Partially Compliant').length,
          frameworksData.filter(f => f.status === 'Non-Compliant').length,
          frameworksData.filter(f => f.status === 'Not Applicable').length
        ],
        backgroundColor: [
          'rgba(34, 197, 94, 0.7)',  // Green for compliant
          'rgba(234, 179, 8, 0.7)',  // Yellow for partially compliant
          'rgba(239, 68, 68, 0.7)',  // Red for non-compliant
          'rgba(107, 114, 128, 0.7)' // Gray for not applicable
        ],
        borderColor: [
          'rgba(34, 197, 94, 1)',
          'rgba(234, 179, 8, 1)',
          'rgba(239, 68, 68, 1)',
          'rgba(107, 114, 128, 1)'
        ],
        borderWidth: 1
      }
    ]
  };

  // Data for framework compliance radar chart
  const radarData = {
    labels: frameworksData.map(framework => framework.name),
    datasets: [
      {
        label: 'Compliance Score',
        data: frameworksData.map(framework => framework.score),
        backgroundColor: 'rgba(59, 130, 246, 0.2)',
        borderColor: 'rgba(59, 130, 246, 1)',
        borderWidth: 2,
        pointBackgroundColor: 'rgba(59, 130, 246, 1)',
        pointBorderColor: '#fff',
        pointHoverBackgroundColor: '#fff',
        pointHoverBorderColor: 'rgba(59, 130, 246, 1)'
      }
    ]
  };

  // Data for controls by framework chart
  const frameworkControlsData = {
    labels: frameworksData.map(framework => framework.name),
    datasets: [
      {
        label: 'Compliant Controls',
        data: frameworksData.map(framework => framework.controls.compliant),
        backgroundColor: 'rgba(34, 197, 94, 0.7)',
        borderColor: 'rgba(34, 197, 94, 1)',
        borderWidth: 1
      },
      {
        label: 'Non-Compliant Controls',
        data: frameworksData.map(framework => framework.controls.nonCompliant),
        backgroundColor: 'rgba(239, 68, 68, 0.7)',
        borderColor: 'rgba(239, 68, 68, 1)',
        borderWidth: 1
      },
      {
        label: 'Not Applicable',
        data: frameworksData.map(framework => framework.controls.notApplicable),
        backgroundColor: 'rgba(107, 114, 128, 0.7)',
        borderColor: 'rgba(107, 114, 128, 1)',
        borderWidth: 1
      }
    ]
  };

  return (
    <ReportPage
      title="Compliance Dashboard"
      exportData={getExportData()}
      contentSelector="#compliance-content"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="Filter controls by compliance status"
            value={compliance}
            onChange={(e) => setCompliance(e.target.value as 'all' | 'compliant' | 'non-compliant')}
            className="min-h-10 min-w-0 max-w-full flex-1 rounded-lg px-3 py-1 border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 rounded-md text-sm text-gray-700 dark:text-gray-200"
          >
            <option value="all">All Controls</option>
            <option value="compliant">Compliant</option>
            <option value="non-compliant">Non-Compliant</option>
          </select>
          <input
            type="text"
            aria-label="Search controls"
            placeholder="Search controls..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="min-h-10 min-w-0 max-w-full flex-1 rounded-lg px-3 py-1 border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 rounded-md text-sm text-gray-700 dark:text-gray-200"
          />
          {(filtering || frameworkParam) && <button type="button" className="min-h-10 px-2 text-sm font-medium underline underline-offset-2"
            onClick={() => { setSelectedFramework(null); setCompliance('all'); setSearchTerm(''); }}>Clear filters</button>}
        </div>
      }
    >
      <ReportStatus
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        onRetry={query.refetch}
      >
        <div id="compliance-content" ref={contentRef}>
          {frameworkParam && !selectedFramework && <p role="status" className="mb-4 text-sm text-content-secondary">This framework is unavailable. Showing all frameworks.</p>}
          <details onToggle={event => setShowCharts(event.currentTarget.open)} className="mb-5 rounded-xl border border-border bg-surface-raised">
            <summary className="cursor-pointer px-4 py-3 text-sm font-semibold">Framework scores and charts</summary>
            {showCharts && <div className="min-w-0 p-3">

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {/* Framework Compliance Radar Chart */}
            <div className="min-w-0 lg:col-span-2 bg-white dark:bg-gray-800 rounded-lg shadow p-5">
              <h3 className="text-lg font-medium mb-4 text-gray-700 dark:text-gray-300">Compliance Framework Scores</h3>
              <div style={{ height: '300px' }}>
                <Radar
                  data={radarData}
                  options={{
                    responsive: true,
                    maintainAspectRatio: false,
                    scales: {
                      r: {
                        min: 0,
                        max: 100,
                        ticks: {
                          stepSize: 20,
                          backdropColor: 'transparent'
                        },
                        grid: {
                          color: 'rgba(107, 114, 128, 0.2)'
                        },
                        angleLines: {
                          color: 'rgba(107, 114, 128, 0.2)'
                        },
                        pointLabels: {
                          color: '#6B7280'
                        }
                      }
                    },
                    plugins: {
                      legend: {
                        display: false
                      },
                      tooltip: {
                        callbacks: {
                          label: function(context) {
                            return `Score: ${context.raw}%`;
                          }
                        }
                      }
                    }
                  }}
                />
              </div>
            </div>

            {/* Overall Compliance Status */}
            <div className="min-w-0 bg-white dark:bg-gray-800 rounded-lg shadow p-5">
              <h3 className="text-lg font-medium mb-4 text-gray-700 dark:text-gray-300">Compliance Status Distribution</h3>
              <div style={{ height: '300px' }}>
                <Doughnut
                  data={complianceStatusData}
                  options={{
                    responsive: true,
                    maintainAspectRatio: false,
                    cutout: '65%',
                    plugins: {
                      legend: {
                        position: 'bottom',
                        labels: {
                          boxWidth: 12,
                          padding: 15,
                          color: '#6B7280'
                        }
                      },
                      tooltip: {
                        callbacks: {
                          label: function(context) {
                            const value = context.raw as number;
                            const total = complianceStatusData.datasets[0].data.reduce((a, b) => (a as number) + (b as number), 0);
                            const percentage = Math.round((value / (total as number)) * 100);
                            return `${context.label}: ${value} (${percentage}%)`;
                          }
                        }
                      }
                    }
                  }}
                />
              </div>
            </div>
          </div>

          {/* Controls by Framework Chart */}
          <div className="min-w-0 bg-white dark:bg-gray-800 rounded-lg shadow p-5 mb-8">
            <h3 className="text-lg font-medium mb-4 text-gray-700 dark:text-gray-300">Controls by Framework</h3>
            <div style={{ height: '300px' }}>
              <Bar
                data={frameworkControlsData}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  plugins: {
                    legend: {
                      position: 'top',
                      labels: {
                        boxWidth: 12,
                        color: '#6B7280'
                      }
                    },
                    tooltip: {
                      mode: 'index',
                      intersect: false
                    }
                  },
                  scales: {
                    x: {
                      grid: {
                        display: false
                      },
                      ticks: {
                        color: '#6B7280'
                      }
                    },
                    y: {
                      stacked: false,
                      grid: {
                        color: 'rgba(107, 114, 128, 0.1)'
                      },
                      ticks: {
                        color: '#6B7280'
                      }
                    }
                  }
                }}
              />
            </div>
          </div>
            </div>}
          </details>

          {/* Compliance Frameworks Cards */}
          {!searchTerm.trim() && compliance === 'all' && (
            <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {frameworksData.map(framework => (
                <button key={framework.id} type="button" aria-pressed={selectedFramework === framework.id}
                  onClick={() => setSelectedFramework(selectedFramework === framework.id ? null : framework.id)}
                  className="min-w-0 rounded-xl border border-border bg-surface-raised p-4 text-left shadow-sm hover:border-primary focus-visible:ring-2 focus-visible:ring-primary aria-pressed:border-primary aria-pressed:ring-1 aria-pressed:ring-primary">
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold">{framework.name}</span>
                    <span className={`rounded-full px-2 py-1 text-xs font-medium ${getStatusColorClass(framework.status)}`}>{framework.status}</span>
                  </span>
                  <span className="mt-1 block text-sm text-content-secondary">{framework.description}</span>
                  <span className="my-3 flex items-center gap-3">
                    <span className="h-2 flex-1 overflow-hidden rounded-full bg-surface-sunken">
                      <span className={`block h-full rounded-full ${getScoreColorClass(framework.score)}`} style={{ width: framework.score + '%' }} />
                    </span>
                    <span className="text-sm font-semibold tabular-nums">{framework.score}%</span>
                  </span>
                  <span className="block text-xs text-content-secondary">{framework.controls.compliant} of {framework.controls.total} compliant · {framework.controls.nonCompliant} non-compliant</span>
                  <span className="mt-1 block text-xs text-content-secondary">Assessed {formatDate(framework.lastAssessment)}</span>
                </button>
              ))}
            </div>
          )}

          {/* Controls Table */}
          <div className="min-w-0 rounded-xl border border-border bg-surface-raised p-4 shadow-sm">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-lg font-semibold">
              {selectedFramework
                ? `${frameworksData.find(f => f.id === selectedFramework)?.name} Controls`
                : 'All Controls'}
            </h3>
            <span role="status" className="text-sm text-content-secondary">{filteredControls.length} of {controlsDataList.length} controls</span>
            </div>

            {filteredControls.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="block w-full text-left xl:table">
                  <thead className="sr-only xl:not-sr-only bg-gray-50 dark:bg-gray-700">
                    <tr>
                      <th scope="col" className="px-3 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                        Control ID
                      </th>
                      <th scope="col" className="px-3 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                        Title
                      </th>
                      <th scope="col" className="px-3 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                        Status
                      </th>
                      <th scope="col" className="px-3 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                        Last Tested
                      </th>
                      <th scope="col" className="px-3 py-3 text-right text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody className="block xl:table-row-group bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
                    {filteredControls.map((control) => (
                      <tr key={control.id} className="grid min-w-0 grid-cols-1 gap-2 py-4 [overflow-wrap:anywhere] xl:table-row hover:bg-gray-50 dark:hover:bg-gray-700">
                        <td className="min-w-0 xl:px-3 xl:py-4 text-sm font-medium text-gray-900 dark:text-white">
                          {control.controlId}
                        </td>
                        <td className="min-w-0 xl:px-3 xl:py-4 text-sm text-gray-500 dark:text-gray-400">
                          <div className="font-medium text-gray-900 dark:text-white">{control.title}</div>
                          <div className="text-sm text-gray-500 dark:text-gray-400 max-w-md">
                            {control.description}
                          </div>
                        </td>
                        <td className="min-w-0 xl:px-3 xl:py-4 whitespace-nowrap">
                          <span className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${getStatusColorClass(control.status)}`}>
                            {control.status}
                          </span>
                        </td>
                        <td className="min-w-0 xl:px-3 xl:py-4 text-sm text-gray-500 dark:text-gray-400">
                          <span className="xl:sr-only">Last tested </span>{formatDate(control.lastTested)}
                        </td>
                        <td className="min-w-0 xl:px-3 xl:py-4 text-right text-sm font-medium">
                          <button type="button" onClick={() => setOpenControlId(control.id)}
                            aria-label={`View ${control.controlId}`} className="min-h-10 text-amber-700 hover:text-amber-900 dark:text-amber-400 dark:hover:text-amber-300">View Details</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="text-center py-8 text-gray-500 dark:text-gray-400">
                No controls found matching your filters. Try adjusting your search criteria.
              </div>
            )}
          </div>
        </div>
      </ReportStatus>
      {openControl && (
        <Modal isOpen title={openControl.controlId + ' · ' + openControl.title} onClose={() => setOpenControlId(null)}>
          <p className="text-sm text-content-secondary">{openControl.description}</p>
          <dl className="space-y-3 text-sm [overflow-wrap:anywhere]">
            <div><dt className="font-semibold">Status</dt><dd>{openControl.status}</dd></div>
            <div><dt className="font-semibold">Requirement</dt><dd>{openControl.requirement || 'No requirement recorded'}</dd></div>
            <div><dt className="font-semibold">Evidence</dt><dd>{openControl.evidence || 'No evidence recorded'}</dd></div>
            {openControl.remediation && <div><dt className="font-semibold">Remediation</dt><dd>{openControl.remediation}</dd></div>}
          </dl>
        </Modal>
      )}
    </ReportPage>
  );
};

export default CompliancePage;
