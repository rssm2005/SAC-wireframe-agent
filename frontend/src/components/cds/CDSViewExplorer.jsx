import { useState, useMemo } from 'react';
import {
  Database, Search, CheckCircle2, ShieldAlert, Code2, Layers, ChevronRight, Loader2, Play,
} from 'lucide-react';

const CDSViewExplorer = ({
  status,
  views = [],
  businessAreas = [],
  selectedViewId,
  onSelectView,
  search,
  onSearchChange,
  businessArea,
  onBusinessAreaChange,
  extractedPackage,
  onExtractMetadata,
  onRunFullWorkflow,
  loading,
}) => {
  const [showDdlNotice, setShowDdlNotice] = useState(false);

  const selectedView = useMemo(
    () => views.find((v) => v.cds_technical_name === selectedViewId) || null,
    [views, selectedViewId],
  );

  const isLive = Boolean(status?.live_s4hana_configured);

  return (
    <div className="demo-card">
      <div className="demo-card-header">
        <div>
          <h3>
            <Database size={18} color="#1769C2" /> SAP S/4HANA CDS Consumption View Explorer
          </h3>
          <p className="demo-subtitle">
            Discover authorized CDS Consumption Views, inspect analytical annotations, and extract metadata before profiling data.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          <span className={`source-badge ${isLive ? 'gemini' : 'fallback'}`}>
            {isLive ? 'Live SAP S/4HANA Connected' : 'Local CDS Reference Mode'}
          </span>
          <span className={`source-badge ${status?.gemini_configured ? 'gemini' : 'fallback'}`}>
            {status?.gemini_configured ? 'Gemini AI Ready' : 'Metadata Fallback Ready'}
          </span>
        </div>
      </div>

      {/* Search & Business Area Filter Bar */}
      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginBottom: '14px', alignItems: 'center' }}>
        <div style={{ position: 'relative', flex: '1 1 280px' }}>
          <Search size={14} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#657C93' }} />
          <input
            type="text"
            className="demo-search"
            style={{ paddingLeft: '32px', width: '100%' }}
            placeholder="Search CDS technical name or business description (e.g., C_SalesOrderItemQry)..."
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
          />
        </div>
        <select
          className="demo-search"
          style={{ width: '220px', flex: '0 0 auto' }}
          value={businessArea}
          onChange={(e) => onBusinessAreaChange(e.target.value)}
          aria-label="Filter CDS Views by Business Area"
        >
          <option value="all">All Business Areas</option>
          {businessAreas.map((area) => (
            <option key={area} value={area}>{area}</option>
          ))}
        </select>
      </div>

      {/* CDS View Cards */}
      <div className="model-selector-grid">
        {views.map((v) => {
          const isSelected = v.cds_technical_name === selectedViewId;
          return (
            <div
              key={v.cds_technical_name}
              className={`model-card ${isSelected ? 'selected' : ''}`}
              onClick={() => onSelectView(v.cds_technical_name)}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                <div>
                  <div style={{ fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', color: '#1769C2', letterSpacing: '0.04em' }}>
                    {v.business_area} • {v.view_type}
                  </div>
                  <h4 style={{ margin: '4px 0', fontSize: '1.02rem', color: '#163A5F' }}>{v.display_name}</h4>
                  <code className="code-pill">{v.cds_technical_name}</code>
                </div>
                {isSelected && <CheckCircle2 size={20} color="#1769C2" />}
              </div>
              <p style={{ fontSize: '0.82rem', color: '#475569', margin: '10px 0' }}>
                {v.description || 'SAP S/4HANA CDS Consumption View.'}
              </p>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', fontSize: '0.74rem' }}>
                <span className="dim-chip">{v.measures_count} Measures</span>
                <span className="dim-chip">{v.dimensions_count} Dimensions</span>
                <span className="dim-chip">{v.time_dimensions_count} Time</span>
                <span className="dim-chip">{v.associations_count} Associations</span>
              </div>
              {v.analytical_capabilities?.length > 0 && (
                <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', marginTop: '8px' }}>
                  {v.analytical_capabilities.slice(0, 3).map((cap) => (
                    <span
                      key={cap}
                      style={{
                        fontSize: '0.68rem',
                        background: '#EAF3FA',
                        color: '#163A5F',
                        border: '1px solid #C8DDF0',
                        borderRadius: '3px',
                        padding: '1px 6px',
                        fontWeight: 600,
                      }}
                    >
                      {cap}
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Selected View Pre-Extraction & DDL Source Notice */}
      {selectedView && (
        <div
          style={{
            marginTop: '14px',
            padding: '12px 14px',
            background: '#F4F8FD',
            border: '1px solid #D8E5F1',
            borderRadius: '6px',
            fontSize: '0.82rem',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#163A5F', fontWeight: 600 }}>
              <Layers size={15} color="#1769C2" />
              Selected CDS View: <code>{selectedView.cds_technical_name}</code> ({selectedView.field_count ?? '?'} fields)
            </div>
            <button
              type="button"
              className="btn-toggle"
              style={{ fontSize: '0.75rem', padding: '4px 10px' }}
              onClick={() => setShowDdlNotice((v) => !v)}
            >
              <Code2 size={13} /> {showDdlNotice ? 'Hide' : 'Check'} DDL Source Access
            </button>
          </div>
          {showDdlNotice && (
            <div style={{ marginTop: '8px', color: '#475569', display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
              <ShieldAlert size={15} color="#D99126" style={{ flexShrink: 0, marginTop: '2px' }} />
              <span>
                {extractedPackage?.ddl_source_available
                  ? 'DDL source retrieved via authorized SAP ADT endpoint.'
                  : (extractedPackage?.ddl_source_limitation
                    || 'Standard OData $metadata endpoints do not expose original CDS DDL source code unless SAP ADT (/sap/bc/adt/ddic/ddl/sources) is configured. Metadata extraction proceeds using all accessible OData/CDS annotations.')}
              </span>
            </div>
          )}
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', marginTop: '18px', flexWrap: 'wrap' }}>
        <button
          type="button"
          className="btn-toggle"
          onClick={onExtractMetadata}
          disabled={loading || !selectedViewId}
        >
          Extract CDS Metadata <ChevronRight size={16} />
        </button>
        <button
          type="button"
          className="btn-generate"
          onClick={onRunFullWorkflow}
          disabled={loading || !selectedViewId}
        >
          {loading ? <Loader2 size={16} className="spin" /> : <Play size={16} />}
          Analyze CDS View &amp; Recommend KPIs
        </button>
      </div>
    </div>
  );
};

export default CDSViewExplorer;
