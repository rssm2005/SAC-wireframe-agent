import { useState } from 'react';
import {
  Sparkles, BarChart3, Plus, CheckSquare, Square, Pencil, Trash2, ArrowUp, ArrowDown, Loader2, LayoutDashboard,
} from 'lucide-react';

const SAC_CHART_OPTIONS = [
  { id: 'bar_column', label: 'Bar / Column' },
  { id: 'stacked_bar_column', label: 'Stacked Bar / Column' },
  { id: 'line', label: 'Line' },
  { id: 'area', label: 'Area' },
  { id: 'combination_column_line', label: 'Combination Column & Line' },
  { id: 'donut', label: 'Donut' },
  { id: 'pie', label: 'Pie' },
  { id: 'waterfall', label: 'Waterfall' },
  { id: 'table', label: 'Analytical Table' },
];

const ModelRecommendationsPanel = ({
  selectedModelIds = [],
  modelAnalyses = {},
  acceptedKpiIdsByModel = {},
  acceptedChartIdsByModel = {},
  onToggleKpi,
  onToggleChart,
  onEditKpi,
  onOpenCustomKpi,
  onOpenCustomChart,
  onUpdateChart,
  onRemoveChart,
  onMoveKpi,
  onMoveChart,
  onNextToCompose,
  isGenerating = false,
}) => {
  const [activeTabId, setActiveTabId] = useState(() => selectedModelIds[0] || '');

  const currentModelId = selectedModelIds.includes(activeTabId) ? activeTabId : (selectedModelIds[0] || '');
  const analysis = modelAnalyses[currentModelId];
  const kpis = analysis?.scored_kpis || [];
  const charts = analysis?.recommended_charts || [];
  const acceptedKpis = acceptedKpiIdsByModel[currentModelId] || new Set();
  const acceptedCharts = acceptedChartIdsByModel[currentModelId] || new Set();
  const measures = (analysis?.classified_model?.measures || []).filter((m) => !m.is_hidden);
  const dims = (analysis?.classified_model?.time_dimensions || []).concat(analysis?.classified_model?.dimensions || []).filter((d) => !d.is_hidden);

  if (!analysis) {
    return (
      <div className="demo-card">
        <p style={{ color: '#657C93' }}>Analyze at least one CDS model first to review model-specific KPI and chart recommendations.</p>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      {/* Model-Specific Review Tabs */}
      <div className="demo-card" style={{ paddingBottom: '12px' }}>
        <div className="demo-card-header" style={{ marginBottom: '10px' }}>
          <div>
            <h3>Model-Specific AI Recommendations &amp; Customisation</h3>
            <p className="demo-subtitle">
              Each CDS Consumption View is reviewed independently. Accept, edit, or create custom KPIs and SAC-compatible charts per model.
            </p>
          </div>
          <button type="button" className="btn-generate" onClick={onNextToCompose} disabled={isGenerating}>
            {isGenerating ? <Loader2 size={15} className="spin" /> : <LayoutDashboard size={15} />}
            {isGenerating ? 'Generating Dashboard...' : 'Generate Dashboard'}
          </button>
        </div>

        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', borderBottom: '1px solid #D8E5F1', paddingBottom: '10px' }}>
          {selectedModelIds.map((mid, i) => {
            const isSel = mid === currentModelId;
            const kCnt = (acceptedKpiIdsByModel[mid] || new Set()).size;
            const cCnt = (acceptedChartIdsByModel[mid] || new Set()).size;
            return (
              <button
                key={mid}
                type="button"
                onClick={() => setActiveTabId(mid)}
                style={{
                  padding: '6px 12px',
                  borderRadius: '4px',
                  border: `1px solid ${isSel ? '#1769C2' : '#D8E5F1'}`,
                  background: isSel ? '#1769C2' : '#F4F8FD',
                  color: isSel ? '#FFFFFF' : '#163A5F',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Model {String.fromCharCode(65 + i)}: {mid} ({kCnt} KPI · {cCnt} Chart)
              </button>
            );
          })}
        </div>
      </div>

      {/* Category 1: Recommended KPI Widgets */}
      <div className="demo-card">
        <div className="demo-card-header">
          <div>
            <h3>
              <Sparkles size={17} color="#1769C2" /> {currentModelId} — Recommended KPI Widgets
            </h3>
            <p className="demo-subtitle">
              Calculated strictly from {analysis.lineage?.actual_count ?? 20} actual records ({analysis.lineage?.data_origin}). Accepted: {acceptedKpis.size}/{kpis.length}.
            </p>
          </div>
          <button type="button" className="btn-toggle" onClick={() => onOpenCustomKpi(currentModelId)}>
            <Plus size={14} /> + Create Custom KPI
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(330px, 1fr))', gap: '10px' }}>
          {kpis.map((item, idx) => {
            const k = item.kpi;
            const isSel = acceptedKpis.has(k.kpi_id);
            return (
              <div
                key={k.kpi_id}
                style={{
                  border: `1px solid ${isSel ? '#1769C2' : '#D8E5F1'}`,
                  borderLeft: `4px solid ${isSel ? '#1769C2' : '#94A3B8'}`,
                  background: isSel ? '#F4F8FD' : '#FFFFFF',
                  borderRadius: '4px',
                  padding: '10px 12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => onToggleKpi(currentModelId, k.kpi_id)}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', fontWeight: 700, color: '#163A5F', fontSize: '0.86rem', textAlign: 'left' }}
                  >
                    {isSel ? <CheckSquare size={15} color="#1769C2" /> : <Square size={15} color="#94A3B8" />}
                    <span>{k.kpi_name}</span>
                  </button>
                  <span style={{ fontSize: '0.7rem', fontWeight: 700, padding: '2px 7px', borderRadius: '999px', background: '#EAF3FA', color: '#1769C2', flexShrink: 0 }}>
                    {item.score}/100
                  </span>
                </div>
                <div style={{ fontSize: '0.75rem', color: '#475569' }}>{k.business_explanation}</div>
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', fontSize: '0.69rem' }}>
                  <span className="code-pill">{k.source_measure} ({k.aggregation})</span>
                  {k.formula && <span className="code-pill">{k.formula}</span>}
                  <span className="dim-chip">Actual: <strong>{item.actual_value !== null && item.actual_value !== undefined ? Number(item.actual_value).toLocaleString(undefined, { maximumFractionDigits: 2 }) : 'N/A'}</strong></span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '4px' }}>
                  <button type="button" className="sac-topn-btn" onClick={() => onEditKpi(currentModelId, item)}>
                    <Pencil size={11} /> Edit / Replace Measure
                  </button>
                  <button type="button" className="sac-topn-btn" onClick={() => onMoveKpi(currentModelId, idx, -1)} disabled={idx === 0}><ArrowUp size={11} /></button>
                  <button type="button" className="sac-topn-btn" onClick={() => onMoveKpi(currentModelId, idx, 1)} disabled={idx === kpis.length - 1}><ArrowDown size={11} /></button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Category 2: Recommended Analytical Charts */}
      <div className="demo-card">
        <div className="demo-card-header">
          <div>
            <h3>
              <BarChart3 size={17} color="#1769C2" /> {currentModelId} — Recommended Analytical Charts
            </h3>
            <p className="demo-subtitle">
              Strictly validated against SACVisualizationRegistry. Accepted: {acceptedCharts.size}/{charts.length}.
            </p>
          </div>
          <button type="button" className="btn-toggle" onClick={() => onOpenCustomChart(currentModelId)}>
            <Plus size={14} /> + Create Custom Chart
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(330px, 1fr))', gap: '10px' }}>
          {charts.map((ch, idx) => {
            const isSel = acceptedCharts.has(ch.chart_id);
            return (
              <div
                key={ch.chart_id}
                style={{
                  border: `1px solid ${isSel ? '#1769C2' : '#D8E5F1'}`,
                  borderLeft: `4px solid ${isSel ? '#0878D1' : '#94A3B8'}`,
                  background: isSel ? '#F4F8FD' : '#FFFFFF',
                  borderRadius: '4px',
                  padding: '10px 12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '7px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => onToggleChart(currentModelId, ch.chart_id)}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', fontWeight: 700, color: '#1769C2', fontSize: '0.84rem', textAlign: 'left' }}
                  >
                    {isSel ? <CheckSquare size={15} color="#1769C2" /> : <Square size={15} color="#94A3B8" />}
                    <span>{ch.title}</span>
                  </button>
                  <span style={{ fontSize: '0.7rem', fontWeight: 700, padding: '2px 7px', borderRadius: '999px', background: '#DCFCE7', color: '#13865C', flexShrink: 0 }}>
                    {ch.suitability_score}/100
                  </span>
                </div>

                <div style={{ fontSize: '0.74rem', color: '#475569' }}>{ch.business_purpose}</div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '6px', fontSize: '0.72rem' }}>
                  <select
                    className="demo-search"
                    style={{ padding: '3px 6px', fontSize: '0.71rem' }}
                    value={ch.chart_type}
                    onChange={(e) => onUpdateChart(currentModelId, ch.chart_id, { chart_type: e.target.value })}
                    title="Change SAC Chart Type"
                  >
                    {SAC_CHART_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                  </select>
                  <select
                    className="demo-search"
                    style={{ padding: '3px 6px', fontSize: '0.71rem' }}
                    value={ch.measure}
                    onChange={(e) => onUpdateChart(currentModelId, ch.chart_id, { measure: e.target.value })}
                    title="Replace Measure"
                  >
                    {measures.map((m) => <option key={m.technical_name} value={m.technical_name}>{m.label}</option>)}
                  </select>
                  <select
                    className="demo-search"
                    style={{ padding: '3px 6px', fontSize: '0.71rem' }}
                    value={ch.dimensions?.[0] || ''}
                    onChange={(e) => onUpdateChart(currentModelId, ch.chart_id, { dimensions: e.target.value ? [e.target.value] : [] })}
                    title="Replace Primary Dimension"
                  >
                    {dims.map((d) => <option key={d.technical_name} value={d.technical_name}>{d.label}</option>)}
                  </select>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.68rem', color: '#657C93' }}>
                  <span>Source: <code>{ch.source_model_id}</code> · {ch.sac_display_name}</span>
                  <div style={{ display: 'flex', gap: '4px' }}>
                    <button type="button" className="sac-topn-btn" onClick={() => onMoveChart(currentModelId, idx, -1)} disabled={idx === 0}><ArrowUp size={11} /></button>
                    <button type="button" className="sac-topn-btn" onClick={() => onMoveChart(currentModelId, idx, 1)} disabled={idx === charts.length - 1}><ArrowDown size={11} /></button>
                    <button type="button" className="sac-topn-btn" onClick={() => onRemoveChart(currentModelId, ch.chart_id)}><Trash2 size={11} color="#D04452" /></button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default ModelRecommendationsPanel;
