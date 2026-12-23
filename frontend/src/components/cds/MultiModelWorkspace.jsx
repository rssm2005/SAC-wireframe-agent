import { useState } from 'react';
import {
  Database, Search, Plus, Trash2, CheckCircle2, Loader2, GitMerge, Play, Eye, Layers, X, Copy, Download,
} from 'lucide-react';
import MetadataExplorer from '../MetadataExplorer';
import CDSDataLineagePreview from './CDSDataLineagePreview';

function formatFriendlySapError(rawErr) {
  if (!rawErr) return '';
  const str = String(rawErr);
  const xmlMsg = str.match(/<localizedMessage[^>]*>([^<]+)<\/localizedMessage>/i)
    || str.match(/<message[^>]*>([^<]+)<\/message>/i);
  const clean = xmlMsg ? xmlMsg[1].trim() : str.replace(/\s*\(URL:\s*https?:\/\/[^)]+\)\s*/gi, '').trim();
  const paramMatch = clean.match(/The parameter\s+"([^"]+)"\s+was not bound/i);
  if (paramMatch) {
    return `Please enter a value for parameter "${paramMatch[1]}" below and click Re-fetch 20 Rows.`;
  }
  return clean;
}

function build70PreviewRows(actualRows = [], columns = []) {
  if (!actualRows.length) return [];
  const taggedActual = actualRows.map((r) => ({ ...r, __lineage: 'Real' }));
  const numericCols = new Set(
    (columns || [])
      .filter((c) => /curr|quan|dec|fltp|int/i.test(c.type || ''))
      .map((c) => c.name),
  );
  const allKeys = Object.keys(actualRows[0] || {}).filter((k) => k !== '__lineage');
  const dimPools = {};
  let baseYears = ['2024', '2025', '2026'];

  allKeys.forEach((k) => {
    if (numericCols.has(k)) return;
    const uniq = Array.from(
      new Set(actualRows.map((r) => r[k]).filter((v) => v !== null && v !== undefined && String(v).trim() !== '').map(String)),
    );
    const lowK = k.toLowerCase();
    if (lowK.includes('year') && !lowK.includes('month') && !lowK.includes('quarter')) {
      const yrAnchor = uniq[0] && /^\d{4}$/.test(uniq[0]) ? parseInt(uniq[0], 10) : 2025;
      baseYears = [String(yrAnchor - 1), String(yrAnchor), String(yrAnchor + 1)];
      dimPools[k] = baseYears;
    } else if (uniq.length <= 1) {
      const v0 = uniq[0] || '';
      if (lowK.includes('company') || lowK.includes('bukrs')) dimPools[k] = ['1000', '2000', '3000', '1710'];
      else if (lowK.includes('salesorg') || lowK.includes('vkorg')) dimPools[k] = ['1010', '1710', '2100', '2510'];
      else if (lowK.includes('channel') || lowK.includes('vtweg')) dimPools[k] = ['10', '20', '30', '40'];
      else if (lowK.includes('division') || lowK.includes('spart')) dimPools[k] = ['00', '01', '02', '03'];
      else if (lowK.includes('group') || lowK.includes('kdgrp')) dimPools[k] = ['01', '02', '03', '04'];
      else if (lowK.includes('risk')) dimPools[k] = ['A', 'B', 'C', 'D'];
      else if (lowK.includes('term') || lowK.includes('zterm')) dimPools[k] = ['NT15', 'NT30', 'NT45', 'NT60'];
      else if (lowK.includes('band')) dimPools[k] = ['B0', 'B1', 'B2', 'B3'];
      else if (lowK.includes('curr') || lowK.includes('waers')) dimPools[k] = [v0 || 'USD'];
      else if (/^\d{6,}$/.test(v0)) {
        const baseN = parseInt(v0, 10);
        dimPools[k] = Array.from({ length: 5 }, (_, idx) => String(baseN + idx).padStart(v0.length, '0'));
      } else if (/^\d+$/.test(v0)) {
        const step = v0.length === 4 ? 100 : 1;
        dimPools[k] = Array.from({ length: 4 }, (_, idx) => String(parseInt(v0, 10) + idx * step).padStart(v0.length, '0'));
      } else if (/^[A-Za-z]$/.test(v0)) {
        dimPools[k] = ['A', 'B', 'C', 'D'];
      } else {
        dimPools[k] = v0 ? [v0, `${v0}_2`, `${v0}_3`, `${v0}_4`] : [''];
      }
    } else {
      dimPools[k] = uniq;
    }
  });

  const dummyRows = [];
  for (let i = 0; i < 50; i += 1) {
    const base = actualRows[(i * 3) % actualRows.length];
    const prevRow = i > 0 ? dummyRows[i - 1] : taggedActual[taggedActual.length - 1];
    const rowYear = baseYears[Math.floor(i / 4) % baseYears.length];
    const rowMonth = String(((i * 5) % 12) + 1).padStart(2, '0');
    const next = { __lineage: 'Dummy' };

    allKeys.forEach((k, colIdx) => {
      const val = base[k];
      const lowK = k.toLowerCase();
      if (numericCols.has(k) && val !== '' && val !== null && val !== undefined && !Number.isNaN(Number(val))) {
        const baseNum = Number(val) !== 0 ? Number(val) : 1200 + ((i * 317) % 14000);
        const factor = 0.75 + ((i * 19 + colIdx * 7) % 60) / 100;
        let numStr = (baseNum * factor).toFixed(2);
        if (prevRow && String(prevRow[k]) === numStr) {
          numStr = (Number(numStr) + 45.25 + (i % 9)).toFixed(2);
        }
        next[k] = numStr;
      } else if (lowK.includes('year') && !lowK.includes('month') && !lowK.includes('quarter')) {
        next[k] = rowYear;
      } else if (lowK.includes('yearmonth') || (lowK.includes('year') && lowK.includes('month'))) {
        next[k] = String(val || '').includes('-') ? `${rowYear}-${rowMonth}` : `${rowYear}${rowMonth}`;
      } else if (lowK.includes('month')) {
        next[k] = rowMonth;
      } else {
        const pool = dimPools[k] || [val];
        let cand = pool[(i * (colIdx + 1) + colIdx * 3) % pool.length];
        if (pool.length > 1 && prevRow && cand === String(prevRow[k])) {
          const others = pool.filter((x) => x !== String(prevRow[k]));
          if (others.length) cand = others[i % others.length];
        }
        next[k] = cand;
      }
    });
    dummyRows.push(next);
  }
  return [...taggedActual, ...dummyRows];
}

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

        {/* Available CDS Catalog */}
        {catalogViews.length === 0 ? (
          <div style={{ padding: '24px 16px', textAlign: 'center', color: '#64748b', background: '#F8FAFC', borderRadius: '8px', border: '1px dashed #CBD5E1', fontSize: '0.88rem' }}>
            {search.trim()
              ? `No SAP CDS Views matched "${search.trim()}".`
              : 'Enter a CDS View name or pattern in the search bar above to retrieve views from SAP ADT.'}
          </div>
        ) : (
        <div className="model-selector-grid">
          {catalogViews.map((v) => {
            const isAdded = selectedModelIds.includes(v.cds_technical_name);
            const isBusy = analyzingIds.has(v.cds_technical_name);
            const hasResult = Boolean(modelAnalyses[v.cds_technical_name]);
            const preload = preloadedModels[v.cds_technical_name];
            const meta = preload?.metadata;
            const classified = modelAnalyses[v.cds_technical_name]?.classified_model;

            const measuresCount = meta
              ? (meta.measures?.length || 0) + (meta.calculatedKpis?.length || 0)
              : classified
                ? (classified.measures?.length || 0)
                : v.measures_count;
            const dimsCount = meta
              ? (meta.dimensions?.length || 0)
              : classified
                ? (classified.dimensions?.length || 0)
                : v.dimensions_count;
            const timeCount = meta
              ? (meta.dimensions || []).filter((d) => /date|year|month|quarter|period|time/i.test(`${d.name || ''} ${d.label || ''}`)).length
              : classified
                ? (classified.dimensions || []).filter((d) => d.dimension_category === 'time').length
                : v.time_dimensions_count;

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
                      <h4 style={{ margin: '3px 0', fontSize: '0.96rem', color: '#163A5F' }}>{meta?.label || v.display_name}</h4>
                      <code className="code-pill">{v.cds_technical_name}</code>
                    </div>
                    {(hasResult || preload?.ready) && (
                      <CheckCircle2 size={18} color="#13865C" title={hasResult ? 'Analyzed' : 'Metadata & Preview loaded'} />
                    )}
                    {isBusy && <Loader2 size={18} className="spin" color="#1769C2" />}
                  </div>
                  <p style={{ fontSize: '0.78rem', color: '#475569', margin: '8px 0' }}>{v.description}</p>
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', fontSize: '0.7rem' }}>
                    <span className="dim-chip">{preload?.loadingMetadata ? '...' : measuresCount} Measures</span>
                    <span className="dim-chip">{preload?.loadingMetadata ? '...' : dimsCount} Dims</span>
                    <span className="dim-chip">{preload?.loadingMetadata ? '...' : timeCount} Time</span>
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
                            onClick={() => onLoadMetadata && onLoadMetadata(v.cds_technical_name)}
                          >
                            <Layers size={11} /> Metadata
                          </button>
                          <button
                            type="button"
                            className="sac-topn-btn"
                            onClick={() => onLoadPreview && onLoadPreview(v.cds_technical_name)}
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

      {/* Pop-up Modal Window for Metadata & Preview */}
      {activePreviewId && activePreload && (
        <div
          onClick={() => onSetActivePreviewId && onSetActivePreviewId(null)}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.55)',
            backdropFilter: 'blur(3px)',
            zIndex: 1050,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '92vw',
              maxWidth: '980px',
              maxHeight: '86vh',
              backgroundColor: '#ffffff',
              borderRadius: '14px',
              boxShadow: '0 24px 48px rgba(15, 23, 42, 0.25)',
              border: '1px solid #DCE7F3',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
            }}
          >
            {/* Modal Header */}
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '14px 20px',
              borderBottom: '1px solid #E2ECF5',
              backgroundColor: '#F8FBFF',
              gap: '12px',
              flexWrap: 'wrap',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <Database size={18} color="#1769C2" />
                <div>
                  <div style={{ fontSize: '1rem', fontWeight: 700, color: '#163A5F' }}>
                    {activePreload.metadata?.label || activePreviewId}
                  </div>
                  <div style={{ fontSize: '0.75rem', color: '#64748b' }}>
                    <code>{activePreviewId}</code>
                    {activePreload.metadata?.sourceView ? ` • Source: ${activePreload.metadata.sourceView}` : ''}
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className={activeSubTab === 'metadata' ? 'btn-generate' : 'sac-topn-btn'}
                  style={{ padding: '6px 12px', fontSize: '0.8rem' }}
                  onClick={() => onLoadMetadata && onLoadMetadata(activePreviewId)}
                >
                  {activePreload.loadingMetadata
                    ? <Loader2 size={13} className="spin" />
                    : activePreload.metadataLoaded
                      ? <CheckCircle2 size={13} color={activeSubTab === 'metadata' ? '#fff' : '#13865C'} />
                      : <Layers size={13} />}
                  {' '}Metadata
                </button>
                <button
                  type="button"
                  className={activeSubTab === 'preview' ? 'btn-generate' : 'sac-topn-btn'}
                  style={{ padding: '6px 12px', fontSize: '0.8rem' }}
                  onClick={() => onLoadPreview && onLoadPreview(activePreviewId)}
                >
                  {activePreload.loadingData
                    ? <Loader2 size={13} className="spin" />
                    : activePreload.dataLoaded
                      ? <CheckCircle2 size={13} color={activeSubTab === 'preview' ? '#fff' : '#13865C'} />
                      : <Eye size={13} />}
                  {' '}Preview (20 Rows)
                </button>
                <button
                  type="button"
                  className={activeSubTab === 'preview70' ? 'btn-generate' : 'sac-topn-btn'}
                  style={{ padding: '6px 12px', fontSize: '0.8rem' }}
                  disabled={!activePreload.dataLoaded || !(activePreload.data?.rows || []).length}
                  title={activePreload.dataLoaded ? 'View 20 Real + 50 Dummy = 70 Rows' : 'Load Preview (20 Rows) first'}
                  onClick={() => onSetActiveSubTab && onSetActiveSubTab('preview70')}
                >
                  <Eye size={13} /> 70 Rows (20 + 50 Dummy)
                </button>
                <button
                  type="button"
                  className="btn-toggle"
                  style={{ padding: '6px 12px', fontSize: '0.8rem' }}
                  disabled={!activePreload.ready || selectedModelIds.includes(activePreviewId)}
                  title={activePreload.ready ? 'Add CDS Model' : 'Load both Metadata and Preview first'}
                  onClick={() => onAddModel(activePreviewId)}
                >
                  <Plus size={14} /> {selectedModelIds.includes(activePreviewId) ? 'Added' : 'Add CDS'}
                </button>
                <button
                  type="button"
                  aria-label="Close popup"
                  onClick={() => onSetActivePreviewId && onSetActivePreviewId(null)}
                  style={{
                    background: 'transparent',
                    border: '1px solid #CBD5E1',
                    borderRadius: '8px',
                    padding: '5px',
                    cursor: 'pointer',
                    color: '#475569',
                    display: 'flex',
                    alignItems: 'center',
                  }}
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div style={{ padding: '18px 20px', overflowY: 'auto', flex: 1 }}>
              {activeSubTab === 'metadata' && (
                <div>
                  {activePreload.loadingMetadata && (
                    <div className="demo-loading-bar">
                      <Loader2 size={18} className="spin" color="#1769C2" />
                      <span>Loading CDS metadata for {activePreviewId}...</span>
                    </div>
                  )}
                  {activePreload.metadataError && (
                    <div className="error-banner" style={{ marginBottom: '12px' }}>
                      <span>{activePreload.metadataError}</span>
                    </div>
                  )}
                  {activePreload.metadata && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', fontSize: '0.78rem' }}>
                          <span className="dim-chip">Dimensions: <strong>{(activePreload.metadata.dimensions || []).length}</strong></span>
                          <span className="dim-chip">Measures: <strong>{(activePreload.metadata.measures || []).length}</strong></span>
                          <span className="dim-chip">Calculated KPIs: <strong>{(activePreload.metadata.calculatedKpis || []).length}</strong></span>
                          <span className="dim-chip">Filters: <strong>{(activePreload.metadata.filters || []).length}</strong></span>
                          <span className="dim-chip">Parameters: <strong>{(activePreload.metadata.parameters || []).length}</strong></span>
                        </div>
                        <button
                          type="button"
                          className="sac-topn-btn"
                          onClick={() => navigator.clipboard.writeText(JSON.stringify(activePreload.metadata, null, 2))}
                        >
                          <Copy size={12} /> Copy JSON
                        </button>
                      </div>

                      <div className="demo-table-wrap" style={{ maxHeight: '420px' }}>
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
                            {(activePreload.metadata.parameters || []).map((p) => (
                              <tr key={`p_${p.name}`}>
                                <td><code>{p.name}</code></td>
                                <td>{p.label || p.name}</td>
                                <td><span className="dim-chip">Parameter</span></td>
                                <td>No</td>
                                <td>{[p.type, p.systemField].filter(Boolean).join(' • ') || '—'}</td>
                              </tr>
                            ))}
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

              {activeSubTab === 'preview' && (
                <div>
                  {activePreload.loadingData && (
                    <div className="demo-loading-bar">
                      <Loader2 size={18} className="spin" color="#1769C2" />
                      <span>Loading first 20 original rows for {activePreviewId} from SAP ADT...</span>
                    </div>
                  )}
                  {activePreload.dataError && (
                    <div className="error-banner" style={{ marginBottom: '12px' }}>
                      <span>{formatFriendlySapError(activePreload.dataError)}</span>
                    </div>
                  )}
                  {(activePreload.metadata?.parameters || []).length > 0 && (
                    <div style={{ padding: '12px', background: '#F8FAFC', borderRadius: '8px', border: '1px solid #E2ECF5', marginBottom: '12px' }}>
                      <div style={{ fontSize: '0.78rem', fontWeight: 600, color: '#163A5F', marginBottom: '8px' }}>
                        CDS Input Parameters (auto-populated from metadata defaults; edit &amp; re-fetch if needed)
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
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', flexWrap: 'wrap', gap: '8px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                          <span className="dim-chip">
                            Rows: <strong>{activePreload.data.rowCount} / {activePreload.data.totalRows}</strong>
                          </span>
                          <code style={{ fontSize: '0.72rem', color: '#64748b', wordBreak: 'break-all' }}>{activePreload.data.url}</code>
                        </div>
                        {(activePreload.data.rows || []).length > 0 && (
                          <button
                            type="button"
                            className="sac-topn-btn"
                            onClick={() => {
                              const cols = (activePreload.data.columns || []).map((c) => c.name);
                              const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
                              const csv = [cols.map(esc).join(','), ...activePreload.data.rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n');
                              const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
                              const a = document.createElement('a');
                              a.href = URL.createObjectURL(blob);
                              a.download = `${activePreviewId}_top20.csv`;
                              a.click();
                            }}
                          >
                            <Download size={12} /> Download CSV
                          </button>
                        )}
                      </div>

                      {(activePreload.data.rows || []).length === 0 ? (
                        <div style={{ fontSize: '0.84rem', color: '#64748b', padding: '12px 0' }}>
                          0 rows returned by SAP ADT for this view.
                        </div>
                      ) : (
                        <div className="demo-table-wrap" style={{ maxHeight: '420px' }}>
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

              {activeSubTab === 'preview70' && activePreload.data && (() => {
                const rows70 = build70PreviewRows(activePreload.data.rows || [], activePreload.data.columns || []);
                return (
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span className="dim-chip">
                          Total: <strong>{rows70.length} Rows</strong> (20 Real + 50 Dummy)
                        </span>
                      </div>
                      <button
                        type="button"
                        className="sac-topn-btn"
                        onClick={() => {
                          const cols = (activePreload.data.columns || []).map((c) => c.name);
                          const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
                          const csv = [
                            ['Lineage', ...cols].map(esc).join(','),
                            ...rows70.map((r) => [r.__lineage, ...cols.map((c) => esc(r[c]))].join(',')),
                          ].join('\n');
                          const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
                          const a = document.createElement('a');
                          a.href = URL.createObjectURL(blob);
                          a.download = `${activePreviewId}_70rows.csv`;
                          a.click();
                        }}
                      >
                        <Download size={12} /> Download 70 Rows CSV
                      </button>
                    </div>
                    <div className="demo-table-wrap" style={{ maxHeight: '420px' }}>
                      <table className="demo-table">
                        <thead>
                          <tr>
                            <th>Source</th>
                            {(activePreload.data.columns || []).map((c) => (
                              <th key={c.name} title={c.type || ''}>{c.description || c.name}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {rows70.map((row, idx) => (
                            <tr key={idx}>
                              <td>
                                <span className={`sac-cond-badge ${row.__lineage === 'Real' ? 'pos' : 'warn'}`}>
                                  {row.__lineage}
                                </span>
                              </td>
                              {(activePreload.data.columns || []).map((c) => (
                                <td key={c.name}>{row[c.name] ?? ''}</td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default MultiModelWorkspace;
