import { useState } from 'react';
import {
  Trash2, ArrowUp, ArrowDown, GripVertical, LayoutDashboard, Layers, Combine, Sliders, Loader2,
} from 'lucide-react';

const MyDashboardWorkspace = ({
  selectedModelIds = [],
  modelAnalyses = {},
  acceptedKpiIdsByModel = {},
  acceptedChartIdsByModel = {},
  dashboards = [],
  onSetDashboards,
  onGenerateDashboards,
  isGenerating,
}) => {
  const [dragState, setDragState] = useState(null); // { dashId, idx }

  // Build available accepted widgets grouped by source model
  const acceptedPool = [];
  selectedModelIds.forEach((mid) => {
    const an = modelAnalyses[mid];
    if (!an) return;
    const kSet = acceptedKpiIdsByModel[mid] || new Set();
    const cSet = acceptedChartIdsByModel[mid] || new Set();
    (an.scored_kpis || []).forEach((s) => {
      if (kSet.has(s.kpi.kpi_id)) {
        acceptedPool.push({
          widget_id: `${mid}__${s.kpi.kpi_id}`,
          kind: 'kpi',
          source_model_id: mid,
          size: 'kpi',
          kpi: s.kpi,
          label: s.kpi.kpi_name,
        });
      }
    });
    (an.recommended_charts || []).forEach((ch) => {
      if (cSet.has(ch.chart_id)) {
        acceptedPool.push({
          widget_id: `${mid}__${ch.chart_id}`,
          kind: 'chart',
          source_model_id: mid,
          size: 'third',
          chart: ch,
          label: ch.title,
        });
      }
    });
  });

  const applyOptionA = () => {
    const next = selectedModelIds
      .filter((mid) => Boolean(modelAnalyses[mid]))
      .map((mid) => {
        const widgets = acceptedPool
          .filter((w) => w.source_model_id === mid)
          .map((w) => ({ ...w, widget_id: `${mid}_${w.widget_id}` }));
        const shortName = modelAnalyses[mid]?.package?.metadata?.display_name?.split('(')[0]?.trim() || mid;
        return {
          dashboard_id: `dash_${mid.toLowerCase()}`,
          name: `${shortName} Dashboard`,
          layout_mode: 'per_model',
          widgets,
        };
      })
      .filter((d) => d.widgets.length > 0);
    onSetDashboards(next);
  };

  const applyOptionB = () => {
    onSetDashboards([
      {
        dashboard_id: 'dash_consolidated',
        name: 'Consolidated Enterprise Dashboard',
        layout_mode: 'consolidated',
        widgets: acceptedPool.map((w, idx) => ({ ...w, widget_id: `cons_${idx}_${w.widget_id}` })),
      },
    ]);
  };

  const addCustomDashboard = () => {
    onSetDashboards([
      ...dashboards,
      {
        dashboard_id: `dash_custom_${Date.now().toString().slice(-5)}`,
        name: `Custom Dashboard ${dashboards.length + 1}`,
        layout_mode: 'custom',
        widgets: [],
      },
    ]);
  };

  const updateDashboard = (dashId, patch) => {
    onSetDashboards(dashboards.map((d) => (d.dashboard_id === dashId ? { ...d, ...patch } : d)));
  };

  const removeDashboard = (dashId) => {
    onSetDashboards(dashboards.filter((d) => d.dashboard_id !== dashId));
  };

  const addWidgetToDashboard = (dashId, poolWidget) => {
    const target = dashboards.find((d) => d.dashboard_id === dashId);
    if (!target) return;
    const copy = { ...poolWidget, widget_id: `${dashId}_${poolWidget.widget_id}_w${target.widgets.length + 1}` };
    updateDashboard(dashId, { widgets: [...target.widgets, copy] });
  };

  const removeWidget = (dashId, wIdx) => {
    const target = dashboards.find((d) => d.dashboard_id === dashId);
    if (!target) return;
    updateDashboard(dashId, { widgets: target.widgets.filter((_, i) => i !== wIdx) });
  };

  const moveWidget = (dashId, fromIdx, toIdx) => {
    const target = dashboards.find((d) => d.dashboard_id === dashId);
    if (!target || toIdx < 0 || toIdx >= target.widgets.length) return;
    const next = [...target.widgets];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    updateDashboard(dashId, { widgets: next });
  };

  const cycleWidgetSize = (dashId, wIdx) => {
    const target = dashboards.find((d) => d.dashboard_id === dashId);
    if (!target) return;
    const sizes = ['third', 'wide', 'full'];
    const cur = target.widgets[wIdx].size || 'third';
    const nextSize = sizes[(sizes.indexOf(cur) + 1) % sizes.length];
    const nextWidgets = target.widgets.map((w, i) => (i === wIdx ? { ...w, size: nextSize } : w));
    updateDashboard(dashId, { widgets: nextWidgets });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <div className="demo-card">
        <div className="demo-card-header">
          <div>
            <h3><LayoutDashboard size={18} color="#1769C2" /> My Dashboard Workspace</h3>
            <p className="demo-subtitle">
              Choose how your final SAC dashboards are organized: one per CDS model, one consolidated dashboard, or a custom drag-and-drop arrangement. Only the dashboards listed below will be generated.
            </p>
          </div>
          <button
            type="button"
            className="btn-generate"
            onClick={onGenerateDashboards}
            disabled={isGenerating || dashboards.length === 0 || dashboards.every((d) => d.widgets.length === 0)}
          >
            {isGenerating ? <Loader2 size={16} className="spin" /> : <LayoutDashboard size={16} />}
            Generate Selected Dashboards ({dashboards.length})
          </button>
        </div>

        {/* 3 Preset Options */}
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button type="button" className="btn-toggle" onClick={applyOptionA}>
            <Layers size={14} /> Option A: One Dashboard per CDS Model
          </button>
          <button type="button" className="btn-toggle" onClick={applyOptionB}>
            <Combine size={14} /> Option B: One Consolidated Dashboard
          </button>
          <button type="button" className="btn-toggle" onClick={addCustomDashboard}>
            <Sliders size={14} /> Option C: + New Custom Dashboard
          </button>
        </div>
      </div>

      {/* Configured Dashboards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(460px, 1fr))', gap: '14px' }}>
        {dashboards.map((dash) => (
          <div key={dash.dashboard_id} className="demo-card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
              <input
                type="text"
                className="demo-search"
                style={{ fontWeight: 700, fontSize: '0.94rem', color: '#163A5F', flex: 1 }}
                value={dash.name}
                onChange={(e) => updateDashboard(dash.dashboard_id, { name: e.target.value })}
                aria-label="Dashboard Name"
              />
              <span className="dim-chip">{dash.widgets.length} widgets</span>
              <button type="button" className="sac-topn-btn" onClick={() => removeDashboard(dash.dashboard_id)} title="Delete Dashboard">
                <Trash2 size={12} color="#D04452" />
              </button>
            </div>

            {/* Add Accepted Widget Dropdown */}
            <div style={{ display: 'flex', gap: '6px' }}>
              <select
                className="demo-search"
                style={{ flex: 1, fontSize: '0.76rem' }}
                defaultValue=""
                onChange={(e) => {
                  const found = acceptedPool.find((p) => p.widget_id === e.target.value);
                  if (found) addWidgetToDashboard(dash.dashboard_id, found);
                  e.target.value = '';
                }}
              >
                <option value="" disabled>+ Add accepted KPI or Chart to this dashboard...</option>
                {acceptedPool.map((p) => (
                  <option key={p.widget_id} value={p.widget_id}>
                    [{p.kind.toUpperCase()}] {p.label} ({p.source_model_id})
                  </option>
                ))}
              </select>
            </div>

            {/* Drag-and-Drop Widget List */}
            {dash.widgets.length === 0 ? (
              <div style={{ padding: '16px', textAlign: 'center', color: '#657C93', fontSize: '0.78rem', background: '#F4F8FD', borderRadius: '4px', border: '1px dashed #C8DDF0' }}>
                No widgets added yet. Select KPIs or charts from the dropdown above.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', maxHeight: '340px', overflowY: 'auto' }}>
                {dash.widgets.map((w, idx) => (
                  <div
                    key={w.widget_id}
                    draggable
                    onDragStart={() => setDragState({ dashId: dash.dashboard_id, idx })}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (dragState && dragState.dashId === dash.dashboard_id && dragState.idx !== idx) {
                        moveWidget(dash.dashboard_id, dragState.idx, idx);
                      }
                      setDragState(null);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      padding: '6px 8px',
                      borderRadius: '4px',
                      background: w.kind === 'kpi' ? '#EAF3FA' : '#FFFFFF',
                      border: '1px solid #D8E5F1',
                      fontSize: '0.76rem',
                      cursor: 'grab',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                      <GripVertical size={13} color="#657C93" style={{ flexShrink: 0 }} />
                      <span
                        style={{
                          fontSize: '0.64rem',
                          fontWeight: 700,
                          padding: '1px 5px',
                          borderRadius: '3px',
                          background: w.kind === 'kpi' ? '#1769C2' : '#163A5F',
                          color: '#FFFFFF',
                          flexShrink: 0,
                        }}
                      >
                        {w.kind.toUpperCase()}
                      </span>
                      <span style={{ fontWeight: 600, color: '#163A5F', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {w.label || w.kpi?.kpi_name || w.chart?.title}
                      </span>
                      <code style={{ fontSize: '0.65rem', color: '#657C93', flexShrink: 0 }}>{w.source_model_id}</code>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                      {w.kind === 'chart' && (
                        <button type="button" className="sac-topn-btn" onClick={() => cycleWidgetSize(dash.dashboard_id, idx)} title="Resize Chart Width">
                          {w.size || 'third'}
                        </button>
                      )}
                      <button type="button" className="sac-topn-btn" onClick={() => moveWidget(dash.dashboard_id, idx, idx - 1)} disabled={idx === 0}><ArrowUp size={11} /></button>
                      <button type="button" className="sac-topn-btn" onClick={() => moveWidget(dash.dashboard_id, idx, idx + 1)} disabled={idx === dash.widgets.length - 1}><ArrowDown size={11} /></button>
                      <button type="button" className="sac-topn-btn" onClick={() => removeWidget(dash.dashboard_id, idx)}><Trash2 size={11} color="#D04452" /></button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

export default MyDashboardWorkspace;
