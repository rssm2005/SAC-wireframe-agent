import { useState, useMemo } from 'react';
import {
  buildGlobalFilterSlots,
  applyGlobalFilters,
  resolveModelSemantics,
  groupRowsBy,
  sumField,
  avgField,
  countDistinct,
  detectCurrency,
  fmtCompactCurrency,
  fmtNumber,
  SAC_THEME,
} from '../../utils/sacDashboardMapper';
import { getKPIStatus } from '../../utils/kpiSemantics';
import {
  buildColumnOption,
  buildLineOption,
  buildComboOption,
  buildHorizontalBarOption,
  buildStacked100BarOption,
  buildDonutOption,
  buildWaterfallOption,
} from '../sac/sacChartOptions';
import DashboardHeader from '../sac/DashboardHeader';
import GlobalFilterBar from '../sac/GlobalFilterBar';
import KPIGrid from '../sac/KPIGrid';
import KPICard from '../sac/KPICard';
import ChartCard from '../sac/ChartCard';
import AnalyticalTable from '../sac/AnalyticalTable';
import DashboardFooter from '../sac/DashboardFooter';
import BlueprintViewer from './BlueprintViewer';
import KPIEditorDrawer from './KPIEditorDrawer';
import ReactECharts from 'echarts-for-react';

function evalKpiValue(rows, kpi) {
  if (!rows || rows.length === 0) return null;
  const agg = (kpi.aggregation || 'SUM').toUpperCase();
  const field = kpi.source_measure;
  const vals = rows.map((r) => Number(r[field])).filter((n) => Number.isFinite(n));
  if (agg === 'COUNT') return rows.length;
  if (agg === 'COUNT_DISTINCT') return countDistinct(rows, field);
  if (kpi.formula && kpi.source_measures?.length >= 2) {
    const m1 = kpi.source_measures[0];
    const m2 = kpi.source_measures[1];
    const s1 = sumField(rows, m1);
    const s2 = sumField(rows, m2);
    if (kpi.formula.includes('/') && kpi.formula.includes('-') && kpi.formula.includes('100')) {
      return s1 !== 0 ? ((s1 - s2) / s1) * 100 : 0;
    }
    if (kpi.formula.includes('/')) return s2 !== 0 ? s1 / s2 : 0;
  }
  if (vals.length === 0) return null;
  if (agg === 'AVG') return vals.reduce((a, b) => a + b, 0) / vals.length;
  if (agg === 'MIN') return Math.min(...vals);
  if (agg === 'MAX') return Math.max(...vals);
  return vals.reduce((a, b) => a + b, 0);
}

const GeneratedDashboardsView = ({
  generatedDashboards = [],
  modelAnalyses = {},
  onBackToCompose,
}) => {
  const [activeIdx, setActiveIdx] = useState(0);
  const [lineageMode, setLineageMode] = useState('actual'); // actual | exploratory
  const [activeFilters, setActiveFilters] = useState({});
  const [showBlueprint, setShowBlueprint] = useState(false);
  const [editingWidget, setEditingWidget] = useState(null); // { kw, scoredKpi }
  const [localKpiOverrides, setLocalKpiOverrides] = useState({});

  const activeDash = generatedDashboards[activeIdx] || generatedDashboards[0];
  const primaryModelId = activeDash?.source_models?.[0] || '';
  const primaryAnalysis = modelAnalyses[primaryModelId];

  const sem = useMemo(
    () => resolveModelSemantics(primaryAnalysis?.classified_model, { kpis: [] }),
    [primaryAnalysis],
  );
  const allPrimaryRows = useMemo(
    () => (lineageMode === 'actual' ? (primaryAnalysis?.actual_rows || []) : (primaryAnalysis?.exploratory_rows || [])),
    [primaryAnalysis, lineageMode],
  );
  const filterSlots = useMemo(() => buildGlobalFilterSlots(sem, allPrimaryRows), [sem, allPrimaryRows]);

  const getRowsForModel = (modelId) => {
    const an = modelAnalyses[modelId];
    if (!an) return [];
    const base = lineageMode === 'actual' ? (an.actual_rows || []) : (an.exploratory_rows || []);
    const mSem = resolveModelSemantics(an.classified_model, { kpis: [] });
    const mSlots = buildGlobalFilterSlots(mSem, base);
    return applyGlobalFilters(base, mSlots, activeFilters);
  };

  const filteredPrimary = useMemo(
    () => applyGlobalFilters(allPrimaryRows, filterSlots, activeFilters),
    [allPrimaryRows, filterSlots, activeFilters],
  );

  const currency = useMemo(() => detectCurrency(filteredPrimary.length ? filteredPrimary : allPrimaryRows, sem), [filteredPrimary, allPrimaryRows, sem]);

  if (!activeDash) return null;

  const handleExportBlueprint = () => {
    const bp = activeDash.blueprint;
    if (!bp) return;
    const blob = new Blob([JSON.stringify(bp, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeDash.dashboard_id}_sac_blueprint_v${bp.blueprintVersion || '2.0.0'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const toggleFilterByField = (fieldName, value) => {
    const slot = filterSlots.find((s) => s.field === fieldName);
    if (!slot || value === undefined || value === null) return;
    const strVal = String(value);
    setActiveFilters((prev) => {
      const cur = prev[slot.id];
      return { ...prev, [slot.id]: cur === strVal ? 'ALL' : strVal };
    });
  };

  const renderChartWidget = (cw) => {
    const ch = cw.chart;
    const rows = getRowsForModel(cw.source_model_id);
    const mAn = modelAnalyses[cw.source_model_id];
    const mSem = resolveModelSemantics(mAn?.classified_model, { kpis: [] });
    const mCrcy = detectCurrency(rows, mSem);
    const dim = ch.dimensions?.[0];
    const meas = ch.measure;
    const secMeas = ch.secondary_measure;
    const canCrossFilter = Boolean(dim && filterSlots.some((s) => s.field === dim));

    if (!rows.length || !meas) {
      return <ChartCard key={cw.widget_id} title={ch.title} subtitle={cw.source_model_id} empty={true} height={260} />;
    }

    if (ch.chart_type === 'table') {
      const cols = [...(ch.dimensions || []).slice(0, 3), meas, ...(secMeas ? [secMeas] : [])].map((f) => ({
        key: f,
        label: f,
        align: f === meas || f === secMeas ? 'right' : 'left',
        numeric: f === meas || f === secMeas,
        render: (f === meas || f === secMeas) ? (v) => fmtNumber(v, 2) : undefined,
      }));
      return (
        <AnalyticalTable
          key={cw.widget_id}
          title={ch.title}
          subtitle={`${cw.source_model_id} • ${rows.length} rows`}
          height={260}
          columns={cols}
          rows={rows.slice(0, 20)}
        />
      );
    }

    const grouped = dim ? Array.from(groupRowsBy(rows, dim).entries()) : [['All', rows]];
    const sorted = dim && (dim.toLowerCase().includes('month') || dim.toLowerCase().includes('quarter'))
      ? grouped.sort((a, b) => a[0].localeCompare(b[0]))
      : grouped
          .map(([k, b]) => [k, b, ch.aggregation === 'AVG' ? avgField(b, meas) : sumField(b, meas)])
          .sort((a, b) => b[2] - a[2])
          .slice(0, 12)
          .map(([k, b]) => [k, b]);

    const labels = sorted.map(([k]) => k);
    const vals1 = sorted.map(([, b]) => Number((ch.aggregation === 'AVG' ? avgField(b, meas) : sumField(b, meas)).toFixed(2)));
    const vals2 = secMeas ? sorted.map(([, b]) => Number(sumField(b, secMeas).toFixed(2))) : [];

    if (ch.chart_type === 'donut' || ch.chart_type === 'pie') {
      const total = vals1.reduce((a, b) => a + b, 0);
      const donutData = labels.map((name, i) => ({ name, value: vals1[i] }));
      return (
        <ChartCard key={cw.widget_id} title={ch.title} subtitle={`${cw.source_model_id} • ${ch.sac_display_name}`} sacType={ch.chart_type} height={260} interactive={canCrossFilter}>
          <ReactECharts
            option={buildDonutOption(donutData, fmtCompactCurrency(total, mCrcy), { innerRadius: '56%', outerRadius: '82%' })}
            notMerge={true}
            style={{ height: '100%', width: '100%' }}
            opts={{ renderer: 'svg' }}
            onEvents={canCrossFilter ? { click: (p) => toggleFilterByField(dim, p?.name) } : undefined}
          />
        </ChartCard>
      );
    }

    let option;
    if (ch.chart_type === 'line' || ch.chart_type === 'area') {
      option = buildLineOption(labels, [{ name: meas, data: vals1, color: SAC_THEME.primary }], { currency: mCrcy });
    } else if (ch.chart_type === 'combination_column_line' && secMeas) {
      option = buildComboOption(labels, meas, vals1, secMeas, vals2, { currency: mCrcy });
    } else if (ch.chart_type === 'waterfall') {
      const total = vals1.reduce((a, b) => a + b, 0);
      option = buildWaterfallOption(
        [...labels.slice(0, 6).map((l, i) => ({ label: l, value: vals1[i], type: 'plus' })), { label: 'Total', value: total, type: 'total' }],
        { currency: mCrcy },
      );
    } else if (ch.chart_type === 'stacked_bar_column') {
      option = buildStacked100BarOption(labels, [{ name: meas, data: vals1 }]);
    } else if (labels.length > 5 && !String(dim || '').toLowerCase().includes('month')) {
      option = buildHorizontalBarOption(labels, vals1, { currency: mCrcy, highlightTop: true });
    } else {
      option = buildColumnOption(labels, [{ name: meas, data: vals1, color: SAC_THEME.primary }], { currency: mCrcy, showAvgLine: true });
    }

    return (
      <ChartCard
        key={cw.widget_id}
        title={ch.title}
        subtitle={`${cw.source_model_id} • ${ch.sac_display_name}`}
        sacType={ch.chart_type}
        height={260}
        interactive={canCrossFilter}
        option={option}
        onChartClick={canCrossFilter ? (p) => toggleFilterByField(dim, labels[p?.dataIndex] ?? p?.name) : null}
      />
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0, width: '100%', height: '100%', overflow: 'hidden' }}>
      {/* Lineage Switcher Bar */}
      <div style={{ background: '#163A5F', color: '#FFFFFF', padding: '4px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.72rem', flexShrink: 0, flexWrap: 'wrap', gap: '8px' }}>
        <span>
          Multi-CDS Scope: <strong>{activeDash.source_models?.join(', ')}</strong> •{' '}
          {lineageMode === 'actual' ? '20 Actual Records per Model' : '90 Exploratory Records per Model (20 Actual + 70 Synthetic)'}
        </span>
        <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
          <button type="button" className={`sac-topn-btn ${lineageMode === 'actual' ? 'active' : ''}`} onClick={() => setLineageMode('actual')}>
            Actuals Only (20)
          </button>
          <button type="button" className={`sac-topn-btn ${lineageMode === 'exploratory' ? 'active' : ''}`} onClick={() => setLineageMode('exploratory')}>
            Exploratory (20+70)
          </button>
          <button type="button" className="sac-header-btn" onClick={() => setShowBlueprint(true)}>
            8-Section Blueprint Viewer
          </button>
        </div>
      </div>

      <div className="sac-shell">
        <DashboardHeader
          pageTitle={activeDash.name}
          currency={currency}
          modelId={activeDash.source_models?.join(' + ') || 'CDS'}
          isDemo={true}
          recordCount={filteredPrimary.length}
          onBackToWorkflow={onBackToCompose}
          onToggleBlueprint={() => setShowBlueprint(true)}
          showBlueprint={showBlueprint}
          onExportJson={handleExportBlueprint}
        />

        {/* User-Configured Dashboard Tabs */}
        <nav className="sac-nav-strip" aria-label="Generated Dashboards">
          <div className="sac-nav-tabs">
            {generatedDashboards.map((d, i) => (
              <button
                key={d.dashboard_id}
                type="button"
                className={`sac-nav-tab ${i === activeIdx ? 'active' : ''}`}
                onClick={() => setActiveIdx(i)}
              >
                {d.name}
              </button>
            ))}
          </div>
          <span className="sac-nav-updated">
            {generatedDashboards.length} User-Configured Dashboard(s)
          </span>
        </nav>

        <div className="sac-workspace-row">
          <div className="sac-canvas">
            <div className="sac-page-heading-bar">
              <h1 className="sac-page-title">{activeDash.name}</h1>
              <span className="sac-page-subtitle">
                Sources: {activeDash.source_models?.join(', ')} • {filteredPrimary.length} of {allPrimaryRows.length} rows
              </span>
            </div>

            <GlobalFilterBar
              slots={filterSlots}
              activeFilters={activeFilters}
              onChangeFilter={(slotId, val) => setActiveFilters((p) => ({ ...p, [slotId]: val }))}
              onClearFilters={() => setActiveFilters({})}
              filteredCount={filteredPrimary.length}
              totalCount={allPrimaryRows.length}
            />

            <div className="sac-page-content">
              {activeDash.kpi_widgets?.length > 0 && (
                <KPIGrid count={Math.min(6, activeDash.kpi_widgets.length)}>
                  {activeDash.kpi_widgets.map((kw) => {
                    const k = localKpiOverrides[kw.widget_id]?.kpi || kw.kpi;
                    const rows = getRowsForModel(kw.source_model_id);
                    const val = evalKpiValue(rows, k);
                    const formatted = val === null
                      ? 'Unavailable'
                      : k.format_hint === 'percent'
                        ? `${val.toFixed(1)}%`
                        : fmtCompactCurrency(val, currency);

                    // Real monthly trend points if time dimension exists
                    const mAn = modelAnalyses[kw.source_model_id];
                    const mSem = resolveModelSemantics(mAn?.classified_model, { kpis: [] });
                    const ymField = mSem.d.yearMonthDim?.technical_name;
                    let hist = [];
                    if (ymField && rows.length) {
                      const grp = groupRowsBy(rows, ymField);
                      hist = Array.from(grp.keys()).sort().map((mk) => evalKpiValue(grp.get(mk), k)).filter((n) => Number.isFinite(n));
                    }
                    const avgPeriod = hist.length >= 2 ? hist.reduce((a, b) => a + b, 0) / hist.length : null;
                    const lastPeriod = hist.length >= 2 ? hist[hist.length - 1] : null;
                    const statusObj = (lastPeriod !== null && avgPeriod !== null)
                      ? getKPIStatus(
                          { direction: localKpiOverrides[kw.widget_id]?.trend_direction || 'higher_is_better', varianceUnit: k.format_hint === 'percent' ? 'pp' : '%', decimals: 1 },
                          lastPeriod,
                          avgPeriod,
                        )
                      : null;

                    return (
                      <KPICard
                        key={kw.widget_id}
                        title={k.kpi_name}
                        value={formatted}
                        unit={k.format_hint === 'percent' ? '%' : (k.unit && k.unit.length <= 6 ? k.unit : (k.format_hint === 'currency' ? currency : ''))}
                        comparison={`${kw.source_model_id} (${rows.length} rows)`}
                        status={statusObj}
                        historicalValues={hist}
                        unavailable={val === null}
                        unavailableHint="Measure unavailable"
                        onEdit={() => setEditingWidget({
                          kw,
                          scoredKpi: localKpiOverrides[kw.widget_id] || {
                            kpi: k,
                            decimal_precision: 2,
                            trend_direction: 'higher_is_better',
                            comparison_logic: 'Period-over-period',
                            actual_value: val,
                          },
                        })}
                      />
                    );
                  })}
                </KPIGrid>
              )}

              {/* Responsive 3-column desktop / 2-column tablet / 1-column mobile chart grid */}
              <div className="sac-custom-chart-grid">
                {(activeDash.chart_widgets || []).map((cw) => {
                  const spanCls = cw.size === 'full' ? 'span-full' : cw.size === 'wide' ? 'span-wide' : 'span-third';
                  return (
                    <div key={cw.widget_id} className={spanCls}>
                      {renderChartWidget(cw)}
                    </div>
                  );
                })}
              </div>
            </div>

            <DashboardFooter
              pageNum={activeIdx + 1}
              totalPages={generatedDashboards.length}
              rowCount={filteredPrimary.length}
              llmRowsSent={0}
              generationSource="cds_multi_model"
            />
          </div>
        </div>
      </div>

      {showBlueprint && activeDash.blueprint && (
        <BlueprintViewer blueprint={activeDash.blueprint} onClose={() => setShowBlueprint(false)} />
      )}

      {editingWidget && (
        <KPIEditorDrawer
          key={editingWidget.kw.widget_id}
          open={true}
          scoredKpi={editingWidget.scoredKpi}
          classifiedModel={modelAnalyses[editingWidget.kw.source_model_id]?.classified_model}
          actualRecords={modelAnalyses[editingWidget.kw.source_model_id]?.actual_rows || []}
          onSave={(updated) => {
            setLocalKpiOverrides((prev) => ({ ...prev, [editingWidget.kw.widget_id]: updated }));
            setEditingWidget(null);
          }}
          onCancel={() => setEditingWidget(null)}
        />
      )}
    </div>
  );
};

export default GeneratedDashboardsView;
