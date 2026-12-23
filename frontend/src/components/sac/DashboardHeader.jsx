import { useState } from 'react';
import { ArrowLeft, Download, LayoutTemplate, BarChart3, Settings2, ChevronDown } from 'lucide-react';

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
  onExportPdf = null,
  onExportPpt = null,
  isExporting = false,
  onOpenSettings = null,
}) => {
  const [exportOpen, setExportOpen] = useState(false);
  return (
    <header className="sac-header" role="banner">
      <div className="sac-header-left">
        <span className="sac-brand-group">
          <span className="sac-brand-icon" aria-hidden="true">
            <BarChart3 size={13} strokeWidth={2.5} />
          </span>
          <span className="sac-brand-mark">SAP Analytics Cloud</span>
        </span>
      </div>

      <div className="sac-header-right">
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
          {(onExportJson || onExportPdf || onExportPpt) && (
            <div style={{ position: 'relative' }}>
              <button
                type="button"
                className="sac-header-btn"
                disabled={isExporting}
                onClick={() => setExportOpen((v) => !v)}
                title="Download Dashboard (JSON, PDF, PPT)"
              >
                <Download size={12} /> <span>{isExporting ? 'Exporting...' : 'Download'}</span> <ChevronDown size={11} />
              </button>
              {exportOpen && (
                <div
                  onMouseLeave={() => setExportOpen(false)}
                  style={{
                    position: 'absolute',
                    top: 'calc(100% + 4px)',
                    right: 0,
                    minWidth: '148px',
                    background: '#FFFFFF',
                    border: '1px solid #CBD5E1',
                    borderRadius: '6px',
                    boxShadow: '0 10px 24px rgba(15, 23, 42, 0.18)',
                    zIndex: 1400,
                    padding: '4px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '2px',
                  }}
                >
                  {onExportJson && (
                    <button
                      type="button"
                      onClick={() => { setExportOpen(false); onExportJson(); }}
                      style={{ textAlign: 'left', padding: '6px 10px', fontSize: '0.76rem', fontWeight: 600, color: '#163A5F', background: 'transparent', border: 'none', borderRadius: '4px', cursor: 'pointer' }}
                    >
                      Download JSON
                    </button>
                  )}
                  {onExportPdf && (
                    <button
                      type="button"
                      onClick={() => { setExportOpen(false); onExportPdf(); }}
                      style={{ textAlign: 'left', padding: '6px 10px', fontSize: '0.76rem', fontWeight: 600, color: '#163A5F', background: 'transparent', border: 'none', borderRadius: '4px', cursor: 'pointer' }}
                    >
                      Download PDF
                    </button>
                  )}
                  {onExportPpt && (
                    <button
                      type="button"
                      onClick={() => { setExportOpen(false); onExportPpt(); }}
                      style={{ textAlign: 'left', padding: '6px 10px', fontSize: '0.76rem', fontWeight: 600, color: '#163A5F', background: 'transparent', border: 'none', borderRadius: '4px', cursor: 'pointer' }}
                    >
                      Download PPT
                    </button>
                  )}
                </div>
              )}
            </div>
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
      </div>
    </header>
  );
};

export default DashboardHeader;
