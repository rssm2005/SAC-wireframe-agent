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
  preloadedModels = {},
  activePreviewId = null,
  activeSubTab = 'catalog',
  onSetActiveSubTab,
  onSetActivePreviewId,
  onLoadMetadata,
  onLoadPreview,
  onUpdatePreloadParam,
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
  const activePreload = activePreviewId ? preloadedModels[activePreviewId] : null;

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

        {/* Sub-Tabs when inspecting Metadata or Preview */}
        {activePreviewId && (
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '12px', borderBottom: '1px solid #E2ECF5', paddingBottom: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className={activeSubTab === 'catalog' ? 'btn-generate' : 'sac-topn-btn'}
              style={{ padding: '5px 12px', fontSize: '0.78rem' }}
              onClick={() => onSetActiveSubTab && onSetActiveSubTab('catalog')}
            >
              Catalog Views
            </button>
            <button
              type="button"
              className={activeSubTab === 'metadata' ? 'btn-generate' : 'sac-topn-btn'}
              style={{ padding: '5px 12px', fontSize: '0.78rem' }}
              onClick={() => {
                if (activePreload?.metadataLoaded) {
                  onSetActiveSubTab && onSetActiveSubTab('metadata');
                } else if (onLoadMetadata) {
                  onLoadMetadata(activePreviewId);
                }
              }}
            >
              {activePreload?.metadataLoaded && <CheckCircle2 size={12} color={activeSubTab === 'metadata' ? '#fff' : '#13865C'} />}
              {' '}Metadata: {activePreviewId}
            </button>
            <button
              type="button"
              className={activeSubTab === 'preview' ? 'btn-generate' : 'sac-topn-btn'}
              style={{ padding: '5px 12px', fontSize: '0.78rem' }}
              onClick={() => {
                if (activePreload?.dataLoaded) {
                  onSetActiveSubTab && onSetActiveSubTab('preview');
                } else if (onLoadPreview) {
                  onLoadPreview(activePreviewId);
                }
              }}
            >
              {activePreload?.dataLoaded && <CheckCircle2 size={12} color={activeSubTab === 'preview' ? '#fff' : '#13865C'} />}
              {' '}Preview (20 Rows): {activePreviewId}
            </button>
            <button
              type="button"
              className="btn-toggle"
              style={{ marginLeft: 'auto', padding: '5px 12px', fontSize: '0.78rem' }}
              disabled={!activePreload?.ready || selectedModelIds.includes(activePreviewId)}
              title={activePreload?.ready ? 'Add CDS Model' : 'Load both Metadata and Preview first'}
              onClick={() => onAddModel(activePreviewId)}
            >
              <Plus size={13} /> {selectedModelIds.includes(activePreviewId) ? 'Added' : 'Add CDS'}
            </button>
          </div>
        )}

        {/* Sub-Tab: Metadata */}
        {activePreviewId && activeSubTab === 'metadata' && activePreload && (
          <div style={{ marginBottom: '12px' }}>
            {activePreload.loadingMetadata && (
              <div className="demo-loading-bar">
                <Loader2 size={18} className="spin" color="#1769C2" />
                <span>Loading CDS metadata for {activePreviewId}...</span>
              </div>
            )}
            {activePreload.metadataError && (
              <div className="error-banner" style={{ marginBottom: '10px' }}>
                <span>{activePreload.metadataError}</span>
              </div>
            )}
            {activePreload.metadata && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', fontSize: '0.78rem' }}>
                  <span className="dim-chip">View: <strong>{activePreload.metadata.view || activePreviewId}</strong></span>
                  <span className="dim-chip">Label: <strong>{activePreload.metadata.label || activePreviewId}</strong></span>
                  <span className="dim-chip">Source: <strong>{activePreload.metadata.sourceView || '—'}</strong></span>
                  <span className="dim-chip">Dimensions: <strong>{(activePreload.metadata.dimensions || []).length}</strong></span>
                  <span className="dim-chip">Measures: <strong>{(activePreload.metadata.measures || []).length}</strong></span>
                  <span className="dim-chip">Calculated KPIs: <strong>{(activePreload.metadata.calculatedKpis || []).length}</strong></span>
                  <span className="dim-chip">Parameters: <strong>{(activePreload.metadata.parameters || []).length}</strong></span>
                </div>
                <div className="demo-table-wrap" style={{ maxHeight: '320px' }}>
                  <table className="demo-table">
                    <thead>
                      <tr>
                        <th>Element</th>
                        <th>Label</th>
                        <th>Role</th>
                        <th>Key</th>
                        <th>Details</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(activePreload.metadata.dimensions || []).map((d) => (
                        <tr key={`d_${d.name}`}>
                          <td><code>{d.name}</code></td>
                          <td>{d.label || d.name}</td>
                          <td>Dimension</td>
                          <td>{d.key ? 'Yes' : 'No'}</td>
                          <td>{d.axis || d.display || '—'}</td>
                        </tr>
                      ))}
                      {(activePreload.metadata.measures || []).map((m) => (
                        <tr key={`m_${m.name}`}>
                          <td><code>{m.name}</code></td>
                          <td>{m.label || m.name}</td>
                          <td>Measure</td>
                          <td>No</td>
                          <td>{[m.aggregation, m.currencyCode, m.unitOfMeasure].filter(Boolean).join(' • ') || '—'}</td>
                        </tr>
                      ))}
                      {(activePreload.metadata.calculatedKpis || []).map((k) => (
                        <tr key={`k_${k.name}`}>
                          <td><code>{k.name}</code></td>
                          <td>{k.label || k.name}</td>
                          <td>Calculated KPI</td>
                          <td>No</td>
                          <td><code>{k.formula}</code></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Sub-Tab: Preview (20 Original Rows) */}
        {activePreviewId && activeSubTab === 'preview' && activePreload && (
          <div style={{ marginBottom: '12px' }}>
            {activePreload.loadingData && (
              <div className="demo-loading-bar">
                <Loader2 size={18} className="spin" color="#1769C2" />
                <span>Loading first 20 original rows for {activePreviewId} from SAP ADT...</span>
              </div>
            )}
            {activePreload.dataError && (
              <div className="error-banner" style={{ marginBottom: '10px' }}>
                <span>{activePreload.dataError}</span>
              </div>
            )}
            {(activePreload.metadata?.parameters || []).length > 0 && (
              <div style={{ padding: '10px 12px', background: '#F8FAFC', borderRadius: '8px', border: '1px solid #E2ECF5', marginBottom: '10px' }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 600, color: '#163A5F', marginBottom: '8px' }}>
                  CDS Input Parameters
                </div>
                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'flex-end' }}>
                  {activePreload.metadata.parameters.map((p) => {
                    const isDate = (p.type || '').toLowerCase().includes('dats') || (p.type || '').toLowerCase().includes('date');
                    return (
                      <div key={p.name} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        <label style={{ fontSize: '0.72rem', color: '#475569' }}>
                          {p.label || p.name} (<code>{p.name}</code>: {p.type})
                        </label>
                        <input
                          type={isDate ? 'date' : 'text'}
                          className="demo-search"
                          style={{ width: '180px' }}
                          value={(activePreload.paramValues || {})[p.name] || ''}
                          placeholder={p.systemField || ''}
                          onChange={(e) => onUpdatePreloadParam && onUpdatePreloadParam(activePreviewId, p.name, e.target.value)}
                        />
                      </div>
                    );
                  })}
                  <button
                    type="button"
                    className="btn-toggle"
                    disabled={activePreload.loadingData}
                    onClick={() => onLoadPreview && onLoadPreview(activePreviewId, activePreload.paramValues || {})}
                  >
                    <Play size={14} /> Re-fetch 20 Rows
                  </button>
                </div>
              </div>
            )}
            {activePreload.data && (
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px', flexWrap: 'wrap', gap: '8px' }}>
                  <span style={{ fontSize: '0.82rem', fontWeight: 600, color: '#163A5F' }}>
                    Original SAP Rows ({activePreload.data.rowCount} / {activePreload.data.totalRows} total)
                  </span>
                  <code style={{ fontSize: '0.72rem', color: '#64748b', wordBreak: 'break-all' }}>{activePreload.data.url}</code>
                </div>
                {(activePreload.data.rows || []).length === 0 ? (
                  <div style={{ fontSize: '0.82rem', color: '#64748b', padding: '8px 0' }}>
                    0 rows returned by SAP ADT for this view.
                  </div>
                ) : (
                  <div className="demo-table-wrap" style={{ maxHeight: '320px' }}>
                    <table className="demo-table">
                      <thead>
                        <tr>
                          {(activePreload.data.columns || []).map((c) => (
                            <th key={c.name} title={c.type || ''}>{c.description || c.name}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {activePreload.data.rows.map((row, idx) => (
                          <tr key={idx}>
                            {(activePreload.data.columns || []).map((c) => (
                              <td key={c.name}>{row[c.name] ?? ''}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Available CDS Catalog (shown when on catalog sub-tab or no preview open) */}
        {(!activePreviewId || activeSubTab === 'catalog') && (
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
                    {(hasResult || preloadedModels[v.cds_technical_name]?.ready) && (
                      <CheckCircle2 size={18} color="#13865C" title={hasResult ? 'Analyzed' : 'Metadata & Preview loaded'} />
                    )}
                    {isBusy && <Loader2 size={18} className="spin" color="#1769C2" />}
                  </div>
                  <p style={{ fontSize: '0.78rem', color: '#475569', margin: '8px 0' }}>{v.description}</p>
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', fontSize: '0.7rem' }}>
                    <span className="dim-chip">{v.measures_count} Measures</span>
                    <span className="dim-chip">{v.dimensions_count} Dims</span>
                    <span className="dim-chip">{v.time_dimensions_count} Time</span>
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '10px', paddingTop: '8px', borderTop: '1px solid #E2ECF5', gap: '6px', flexWrap: 'wrap' }}>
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
                    <>
                      <button
                        type="button"
                        className="sac-topn-btn"
                        disabled={Boolean(preloadedModels[v.cds_technical_name]?.loadingMetadata)}
                        onClick={() => onLoadMetadata && onLoadMetadata(v.cds_technical_name)}
                      >
                        {preloadedModels[v.cds_technical_name]?.loadingMetadata
                          ? <Loader2 size={11} className="spin" />
                          : preloadedModels[v.cds_technical_name]?.metadataLoaded
                            ? <CheckCircle2 size={11} color="#13865C" />
                            : <Layers size={11} />}
                        {' '}Metadata
                      </button>
                      <button
                        type="button"
                        className="sac-topn-btn"
                        disabled={Boolean(preloadedModels[v.cds_technical_name]?.loadingData)}
                        onClick={() => onLoadPreview && onLoadPreview(v.cds_technical_name)}
                      >
                        {preloadedModels[v.cds_technical_name]?.loadingData
                          ? <Loader2 size={11} className="spin" />
                          : preloadedModels[v.cds_technical_name]?.dataLoaded
                            ? <CheckCircle2 size={11} color="#13865C" />
                            : <Eye size={11} />}
                        {' '}Preview
                      </button>
                      <button
                        type="button"
                        className="btn-toggle"
                        style={{ flex: 1, justifyContent: 'center', padding: '5px 10px', fontSize: '0.78rem' }}
                        disabled={!preloadedModels[v.cds_technical_name]?.ready}
                        title={preloadedModels[v.cds_technical_name]?.ready ? 'Add CDS Model' : 'Load both Metadata and Preview first'}
                        onClick={() => onAddModel(v.cds_technical_name)}
                      >
                        <Plus size={14} /> Add CDS
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        )}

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
