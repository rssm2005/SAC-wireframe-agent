import { ArrowLeft, Download, LayoutTemplate, BarChart3, Settings2 } from 'lucide-react';

const DashboardHeader = ({
  pageTitle,
  currency = 'USD',
  modelId = '',
  isDemo = true,
  recordCount = null,
  onBackToWorkflow,
  onToggleBlueprint,
  showBlueprint = false,
  onExportJson,
  onOpenSettings = null,
}) => {
  return (
    <header className="sac-header" role="banner">
      <div className="sac-header-left">
        <span className="sac-brand-group">
          <span className="sac-brand-icon" aria-hidden="true">
            <BarChart3 size={13} strokeWidth={2.5} />
          </span>
          <span className="sac-brand-mark">SAP Analytics Cloud</span>
        </span>
        <span className="sac-brand-divider" aria-hidden="true" />
        <nav className="sac-header-breadcrumb" aria-label="Dashboard Breadcrumb">
          <span className="sac-bc-root">Sales Performance Dashboard</span>
          <span className="sac-header-slash" aria-hidden="true">/</span>
          <span className="sac-bc-current">{pageTitle}</span>
        </nav>
      </div>

      <div className="sac-header-right">
        <span
          className={`sac-env-pill ${isDemo ? 'demo' : 'live'}`}
          title={isDemo ? 'Running with locally generated simulated preview data. Zero rows sent to LLM.' : 'Connected to live SAP Datasphere source.'}
        >
          <span className="sac-dot" aria-hidden="true" />
          {isDemo ? 'Demo • Simulated' : 'Live SAP'}
        </span>

        <span className="sac-meta-chip" title={`Analytical Model: ${modelId || 'SAMPLE_AM'}`}>
          {modelId || 'SAMPLE_AM'}
        </span>
        {recordCount !== null && (
          <span className="sac-meta-chip" title="Records in active dashboard scope">
            {recordCount} rows
          </span>
        )}
        <span className="sac-meta-chip currency" title={`Display Currency: ${currency}`}>
          {currency}
        </span>

        <span className="sac-meta-divider" aria-hidden="true" />

        <div className="sac-header-actions">
          {onBackToWorkflow && (
            <button
              type="button"
              className="sac-header-btn"
              onClick={onBackToWorkflow}
              title="Return to AI Metadata & KPI Discovery Workflow"
            >
              <ArrowLeft size={12} /> <span>AI Steps</span>
            </button>
          )}
          {onToggleBlueprint && (
            <button
              type="button"
              className={`sac-header-btn ${showBlueprint ? 'active' : ''}`}
              aria-pressed={showBlueprint}
              onClick={onToggleBlueprint}
              title="Toggle AI Specification Blueprint Drawer"
            >
              <LayoutTemplate size={12} /> <span>Blueprint</span>
            </button>
          )}
          {onExportJson && (
            <button
              type="button"
              className="sac-header-btn"
              onClick={onExportJson}
              title="Export Dashboard Specification JSON"
            >
              <Download size={12} /> <span>JSON</span>
            </button>
          )}
          {onOpenSettings && (
            <button
              type="button"
              className="sac-header-btn"
              onClick={onOpenSettings}
              title="Dashboard Settings"
            >
              <Settings2 size={12} />
            </button>
          )}
        </div>

        <span
          className="sac-avatar"
          title={isDemo ? 'Demo Mode Session (No SAP OAuth required)' : 'Authenticated SAP User'}
          aria-label={isDemo ? 'Demo Mode' : 'SAP User'}
        >
          {isDemo ? 'DM' : 'SA'}
        </span>
      </div>
    </header>
  );
};

export default DashboardHeader;
