import { useState } from 'react';
import {
  Database, Search, Plus, Trash2, CheckCircle2, Loader2, GitMerge, Play, Eye, Layers,
} from 'lucide-react';
import MetadataExplorer from '../MetadataExplorer';
import CDSDataLineagePreview from './CDSDataLineagePreview';

const MultiModelWorkspace = ({
  status,
  catalogViews = [],
  businessAreas = [],
  search,
  onSearchChange,
  businessArea,
  onBusinessAreaChange,
  selectedModelIds = [],
  onAddModel,
  onRemoveModel,
  modelAnalyses = {},
  analyzingIds = new Set(),
  relationships = [],
  acceptedRelIds = new Set(),
  onToggleRelationship,
  onAnalyzeAll,
  onNextToReview,
  privacyPolicy,
  onChangePrivacyPolicy,
  onReExtractModelData,
}) => {
  const [inspectingId, setInspectingId] = useState(null);
  const [inspectMode, setInspectMode] = useState('metadata'); // metadata | data

  const allReady = selectedModelIds.length > 0 && selectedModelIds.every((id) => Boolean(modelAnalyses[id]));
  const isLive = Boolean(status?.live_s4hana_configured);
  const inspectedAnalysis = inspectingId ? modelAnalyses[inspectingId] : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      {/* Central Workspace Card */}
      <div className="demo-card">
        <div className="demo-card-header">
          <div>
            <h3>
              <Database size={18} color="#1769C2" /> CDS Model Workspace (Multi-Model Selection)
            </h3>
            <p className="demo-subtitle">
              Discover and add any number of SAP S/4HANA CDS Consumption Views. Each model is analyzed independently before cross-model compatibility checks.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
            <span className={`source-badge ${isLive ? 'gemini' : 'fallback'}`}>
              {isLive ? 'Live SAP S/4HANA' : 'Local CDS Reference'}
            </span>
            <span className="dim-chip">Selected: <strong>{selectedModelIds.length}</strong> models</span>
          </div>
        </div>

        {/* Search & Filter */}
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginBottom: '12px' }}>
          <div style={{ position: 'relative', flex: '1 1 280px' }}>
            <Search size={14} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#657C93' }} />
            <input
              type="text"
              className="demo-search"
              style={{ paddingLeft: '32px', width: '100%' }}
              placeholder="Search CDS Views by technical name or description..."
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
            />
          </div>
          <select
            className="demo-search"
            style={{ width: '210px', flex: '0 0 auto' }}
            value={businessArea}
            onChange={(e) => onBusinessAreaChange(e.target.value)}
            aria-label="Filter CDS Views by Business Area"
          >
            <option value="all">All Business Areas</option>
            {businessAreas.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        </div>

        {/* Available CDS Catalog */}
        <div className="model-selector-grid">
          {catalogViews.map((v) => {
            const isAdded = selectedModelIds.includes(v.cds_technical_name);
            const isBusy = analyzingIds.has(v.cds_technical_name);
            const hasResult = Boolean(modelAnalyses[v.cds_technical_name]);
            return (
              <div
                key={v.cds_technical_name}
                className={`model-card ${isAdded ? 'selected' : ''}`}
                style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}
              >
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                    <div>
                      <div style={{ fontSize: '0.68rem', fontWeight: 700, textTransform: 'uppercase', color: '#1769C2' }}>
                        {v.business_area} • {v.view_type}
                      </div>
                      <h4 style={{ margin: '3px 0', fontSize: '0.96rem', color: '#163A5F' }}>{v.display_name}</h4>
                      <code className="code-pill">{v.cds_technical_name}</code>
                    </div>
                    {hasResult && <CheckCircle2 size={18} color="#13865C" title="Analyzed" />}
                    {isBusy && <Loader2 size={18} className="spin" color="#1769C2" />}
                  </div>
                  <p style={{ fontSize: '0.78rem', color: '#475569', margin: '8px 0' }}>{v.description}</p>
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', fontSize: '0.7rem' }}>
                    <span className="dim-chip">{v.measures_count} Measures</span>
                    <span className="dim-chip">{v.dimensions_count} Dims</span>
                    <span className="dim-chip">{v.time_dimensions_count} Time</span>
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '10px', paddingTop: '8px', borderTop: '1px solid #E2ECF5', gap: '6px' }}>
                  {isAdded ? (
                    <>
                      <button
                        type="button"
                        className="sac-topn-btn"
                        style={{ color: '#D04452' }}
                        onClick={() => onRemoveModel(v.cds_technical_name)}
                      >
                        <Trash2 size={11} /> Remove
                      </button>
                      {hasResult && (
                        <div style={{ display: 'flex', gap: '4px' }}>
                          <button
                            type="button"
                            className="sac-topn-btn"
                            onClick={() => { setInspectingId(v.cds_technical_name); setInspectMode('metadata'); }}
                          >
                            <Layers size={11} /> Metadata
                          </button>
                          <button
                            type="button"
                            className="sac-topn-btn"
                            onClick={() => { setInspectingId(v.cds_technical_name); setInspectMode('data'); }}
                          >
                            <Eye size={11} /> 20+50 Data
                          </button>
                        </div>
                      )}
                    </>
                  ) : (
                    <button
                      type="button"
                      className="btn-toggle"
                      style={{ width: '100%', justifyContent: 'center', padding: '5px 10px', fontSize: '0.78rem' }}
                      onClick={() => onAddModel(v.cds_technical_name)}
                    >
                      <Plus size={14} /> Add CDS Model
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Action Row */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '16px', flexWrap: 'wrap', gap: '10px' }}>
          <span style={{ fontSize: '0.8rem', color: '#657C93' }}>
            {selectedModelIds.length === 0
              ? 'Add 1 or more CDS Consumption Views to begin.'
              : `Selected queue: ${selectedModelIds.join(', ')}`}
          </span>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn-generate"
              onClick={onAnalyzeAll}
              disabled={selectedModelIds.length === 0 || analyzingIds.size > 0}
            >
              {analyzingIds.size > 0 ? <Loader2 size={16} className="spin" /> : <Play size={16} />}
              {analyzingIds.size > 0
                ? `Analyzing (${analyzingIds.size} remaining)...`
                : `Analyze Selected Models (${selectedModelIds.length})`}
            </button>
            {allReady && (
              <button type="button" className="btn-toggle" onClick={onNextToReview}>
                Review Model Recommendations →
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Cross-Model Relationships Panel */}
      {relationships.length > 0 && (
        <div className="demo-card">
          <div className="demo-card-header">
            <div>
              <h3><GitMerge size={18} color="#1769C2" /> Cross-Model Relationship Discovery</h3>
              <p className="demo-subtitle">
                Discovered conformed dimensions, keys, and grain compatibility across selected models. Accept valid relationships to enable consolidated dashboards.
              </p>
            </div>
          </div>
          <div className="demo-table-wrap">
            <table className="demo-table">
              <thead>
                <tr>
                  <th>Include</th>
                  <th>Source Model</th>
                  <th>Target Model</th>
                  <th>Shared Keys / Dimensions</th>
                  <th>Cardinality</th>
                  <th>Status</th>
                  <th>Rationale</th>
                </tr>
              </thead>
              <tbody>
                {relationships.map((r) => {
                  const isAccepted = acceptedRelIds.has(r.relationship_id);
                  const isBad = r.validation_status === 'incompatible';
                  return (
                    <tr key={r.relationship_id}>
                      <td>
                        <input
                          type="checkbox"
                          checked={isAccepted}
                          disabled={isBad}
                          onChange={() => onToggleRelationship(r.relationship_id)}
                          aria-label={`Accept relationship ${r.source_model} to ${r.target_model}`}
                        />
                      </td>
                      <td><code>{r.source_model}</code></td>
                      <td><code>{r.target_model}</code></td>
                      <td>{r.relationship_fields?.join(', ') || '—'}</td>
                      <td>{r.cardinality}</td>
                      <td>
                        <span
                          className={`sac-cond-badge ${
                            r.validation_status === 'valid' ? 'pos' : r.validation_status === 'warning' ? 'warn' : 'neg'
                          }`}
                        >
                          {r.validation_status.toUpperCase()}
                        </span>
                      </td>
                      <td style={{ fontSize: '0.76rem', color: '#475569' }}>{r.rationale}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Optional Metadata / Data Inspector Drawer-inline */}
      {inspectedAnalysis && (
        <div className="demo-card">
          <div className="demo-card-header">
            <h3>Inspecting: <code>{inspectingId}</code> ({inspectMode === 'metadata' ? 'Metadata & Classification' : '20 Actual + 70 Synthetic Lineage'})</h3>
            <button type="button" className="btn-toggle" onClick={() => setInspectingId(null)}>Close Inspector</button>
          </div>
          {inspectMode === 'metadata' ? (
            <MetadataExplorer mode="classified" classifiedModel={inspectedAnalysis.classified_model} />
          ) : (
            <CDSDataLineagePreview
              dataPayload={inspectedAnalysis}
              privacyPolicy={privacyPolicy}
              onChangePrivacyPolicy={onChangePrivacyPolicy}
              onRegenerate={() => onReExtractModelData(inspectingId)}
              loading={analyzingIds.has(inspectingId)}
            />
          )}
        </div>
      )}
    </div>
  );
};

export default MultiModelWorkspace;
