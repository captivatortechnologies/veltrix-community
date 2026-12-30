import React, { ReactNode } from 'react';
import ExportDropdown from './ExportDropdown';

/**
 * Report page props
 */
interface ReportPageProps {
  /**
   * Title of the report
   */
  title: string;
  
  /**
   * Children to render in the report
   */
  children: ReactNode;
  
  /**
   * Data to export (for CSV and Excel)
   */
  exportData: Record<string, unknown>[];
  
  /**
   * CSS selector for the content to export (for PDF and PNG)
   */
  contentSelector: string;
  
  /**
   * Actions to display next to the export dropdown (optional)
   */
  actions?: ReactNode;
}

/**
 * Report Page component
 * Provides a consistent layout for all report pages
 * with title, export functionality, and content area
 */
const ReportPage: React.FC<ReportPageProps> = ({
  title,
  children,
  exportData,
  contentSelector,
  actions
}) => {
  return (
    <div className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">{title}</h2>
        <div className="ml-auto">
          <ExportDropdown title={title} data={exportData} contentSelector={contentSelector} />
        </div>
      </div>
      {actions && <div className="min-w-0">{actions}</div>}
      {children}
    </div>
  );
};

export default ReportPage;
