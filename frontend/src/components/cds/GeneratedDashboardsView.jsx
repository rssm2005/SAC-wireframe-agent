import { useState, useMemo } from 'react';
import { Pencil, X } from 'lucide-react';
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

function resolveNonZeroMeasure(rows, measureName) {
  if (!rows?.length || !measureName) return measureName;
  const hasNonZero = (f) =>
    rows.some((r) => {
      const v = Number(r?.[f]);
      return Number.isFinite(v) && v !== 0;
    });
  if (hasNonZero(measureName)) return measureName;

  const sample = rows[0] || {};
  const numericKeys = Object.keys(sample).filter(
    (k) => !k.startsWith('__') && hasNonZero(k) && !/month|year|quarter|day|id|code|org|div/i.test(k),
  );
  if (!numericKeys.length) return measureName;
  const low = String(measureName).toLowerCase();
  if (low.includes('target') || low.includes('plan') || low.includes('budget')) {
    return numericKeys.find((k) => /target|plan|budget/i.test(k)) || numericKeys[0];
  }
  return numericKeys.find((k) => /actual|net|amount|revenue|sales|qty|quantity/i.test(k)) || numericKeys[0];
}

function evalKpiValue(rows, kpi) {
  if (!rows || rows.length === 0) return null;
  const agg = (kpi.aggregation || 'SUM').toUpperCase();
  const field = resolveNonZeroMeasure(rows, kpi.source_measure);
  const vals = rows.map((r) => Number(r[field])).filter((n) => Number.isFinite(n));
  if (agg === 'COUNT') return rows.length;
  if (agg === 'COUNT_DISTINCT') return countDistinct(rows, field);
  if (kpi.formula && kpi.source_measures?.length >= 2) {
    const m1 = resolveNonZeroMeasure(rows, kpi.source_measures[0]);
    const m2 = resolveNonZeroMeasure(rows, kpi.source_measures[1]);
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
  const [lineageMode, setLineageMode] = useState('exploratory'); // actual | exploratory
  const [activeFilters, setActiveFilters] = useState({});
  const [showBlueprint, setShowBlueprint] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [editingWidget, setEditingWidget] = useState(null); // { kw, scoredKpi }
  const [localKpiOverrides, setLocalKpiOverrides] = useState({});
  const [editingChart, setEditingChart] = useState(null); // { widget_id, draft }
  const [localChartOverrides, setLocalChartOverrides] = useState({});

  const addedModelIds = useMemo(() => Object.keys(modelAnalyses), [modelAnalyses]);
  const CHART_TYPE_CHOICES = [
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
  const COLOR_SWATCHES = ['#1769C2', '#16865B', '#D99A32', '#D14352', '#6366F1', '#0D9488', '#0B2545'];

  const getAnalysisForModel = (modelId) => {
    if (!modelId) return Object.values(modelAnalyses)[0];
    if (modelAnalyses[modelId]) return modelAnalyses[modelId];
    const k = Object.keys(modelAnalyses).find((key) => key.toLowerCase() === String(modelId).toLowerCase());
    return k ? modelAnalyses[k] : Object.values(modelAnalyses)[0];
  };

  const activeDash = generatedDashboards[activeIdx] || generatedDashboards[0];
  const primaryModelId = activeDash?.source_models?.[0] || '';
  const primaryAnalysis = getAnalysisForModel(primaryModelId);

  const sem = useMemo(
    () => resolveModelSemantics(primaryAnalysis?.classified_model, { kpis: [] }),
    [primaryAnalysis],
  );
  const allPrimaryRows = useMemo(
    () => (
      lineageMode === 'actual'
        ? (primaryAnalysis?.actual_rows || [])
        : (primaryAnalysis?.synthetic_rows?.length
            ? primaryAnalysis.synthetic_rows
            : (primaryAnalysis?.exploratory_rows || []).filter((r) => r.__lineage === 'synthetic'))
    ),
    [primaryAnalysis, lineageMode],
  );
  const filterSlots = useMemo(() => {
    const dims = (primaryAnalysis?.classified_model?.dimensions || []).filter((d) => !d.is_hidden);
    const seenFields = new Set();
    const seenLabels = new Set();
    const candidates = [];

    for (const d of dims) {
      const field = d.technical_name;
      if (!field || seenFields.has(field)) continue;
      const rawLabel = (d.label || field).trim();
      const normLabel = rawLabel.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (seenLabels.has(normLabel)) continue;

      const opts = Array.from(
        new Set(
          allPrimaryRows
            .map((r) => r?.[field])
            .filter((v) => v !== null && v !== undefined && String(v).trim() !== '')
            .map(String),
        ),
      ).sort();
      if (opts.length === 0) continue;

      seenFields.add(field);
      seenLabels.add(normLabel);
      candidates.push({
        id: field,
        label: rawLabel,
        field,
        options: opts,
        disabled: false,
      });
    }

    // Prioritize filters with multiple distinct values first, then take up to 5
    candidates.sort((a, b) => (b.options.length > 1 ? 1 : 0) - (a.options.length > 1 ? 1 : 0));
    return candidates.slice(0, 5);
  }, [allPrimaryRows, primaryAnalysis]);

  const getRowsForModel = (modelId) => {
    const an = getAnalysisForModel(modelId);
    if (!an) return [];
    const base = lineageMode === 'actual'
      ? (an.actual_rows || [])
      : (an.synthetic_rows?.length
          ? an.synthetic_rows
          : (an.exploratory_rows || []).filter((r) => r.__lineage === 'synthetic'));
    return applyGlobalFilters(base, filterSlots, activeFilters);
  };

  const filteredPrimary = useMemo(
    () => applyGlobalFilters(allPrimaryRows, filterSlots, activeFilters),
    [allPrimaryRows, filterSlots, activeFilters],
  );

  const currency = useMemo(() => detectCurrency(filteredPrimary.length ? filteredPrimary : allPrimaryRows, sem), [filteredPrimary, allPrimaryRows, sem]);

  if (!activeDash) return null;

  const captureDashboardCanvas = async () => {
    const html2canvas = (await import('html2canvas')).default;
    const node = document.querySelector('.sac-canvas');
    if (!node) return null;
    const shell = document.querySelector('.sac-shell');
    const row = document.querySelector('.sac-workspace-row');
    const rootWrapper = shell ? shell.parentElement : null;

    const origNodeOverflow = node.style.overflow;
    const origNodeHeight = node.style.height;
    const origShellOverflow = shell ? shell.style.overflow : '';
    const origShellHeight = shell ? shell.style.height : '';
    const origRowOverflow = row ? row.style.overflow : '';
    const origRowHeight = row ? row.style.height : '';
    const origRootOverflow = rootWrapper ? rootWrapper.style.overflow : '';
    const origRootHeight = rootWrapper ? rootWrapper.style.height : '';

    node.style.overflow = 'visible';
    node.style.height = 'auto';
    if (shell) { shell.style.overflow = 'visible'; shell.style.height = 'auto'; }
    if (row) { row.style.overflow = 'visible'; row.style.height = 'auto'; }
    if (rootWrapper) { rootWrapper.style.overflow = 'visible'; rootWrapper.style.height = 'auto'; }

    await new Promise((r) => setTimeout(r, 180));
    try {
      return await html2canvas(node, {
        scale: 2,
        useCORS: true,
        backgroundColor: '#F4F8FD',
        scrollX: 0,
        scrollY: 0,
        width: node.scrollWidth,
        height: node.scrollHeight,
        windowWidth: node.scrollWidth,
        windowHeight: node.scrollHeight,
      });
    } finally {
      node.style.overflow = origNodeOverflow;
      node.style.height = origNodeHeight;
      if (shell) { shell.style.overflow = origShellOverflow; shell.style.height = origShellHeight; }
      if (row) { row.style.overflow = origRowOverflow; row.style.height = origRowHeight; }
      if (rootWrapper) { rootWrapper.style.overflow = origRootOverflow; rootWrapper.style.height = origRootHeight; }
    }
  };

  const handleExportPdf = async () => {
    setIsExporting(true);
    try {
      const { jsPDF } = await import('jspdf');
      const canvas = await captureDashboardCanvas();
      if (!canvas) return;
      const imgData = canvas.toDataURL('image/jpeg', 0.94);
      // Fit entire dashboard onto a single A4 landscape page
      const pageW = 841.89;
      const pageH = 595.28;
      const margin = 16;
      const maxW = pageW - margin * 2;
      const maxH = pageH - margin * 2;
      const ratio = Math.min(maxW / canvas.width, maxH / canvas.height);
      const drawW = canvas.width * ratio;
      const drawH = canvas.height * ratio;
      const x = (pageW - drawW) / 2;
      const y = (pageH - drawH) / 2;

      const pdf = new jsPDF({
        orientation: 'landscape',
        unit: 'pt',
        format: 'a4',
      });
      pdf.setFillColor(244, 248, 253);
      pdf.rect(0, 0, pageW, pageH, 'F');
      pdf.addImage(imgData, 'JPEG', x, y, drawW, drawH, undefined, 'FAST');
      pdf.save(`${activeDash.dashboard_id || 'sac_dashboard'}.pdf`);
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportPpt = async () => {
    setIsExporting(true);
    try {
      const canvas = await captureDashboardCanvas();
      if (!canvas) return;
      const imgData = canvas.toDataURL('image/png');
      const title = activeDash.name || 'SAC Dashboard';
      const slideHtml = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:p="urn:schemas-microsoft-com:office:powerpoint">
<head><meta charset="utf-8"><title>${title}</title>
<style>
  @page { size: 13.333in 7.5in; margin: 0.25in; }
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: #F4F8FD; font-family: Segoe UI, Arial, sans-serif; }
  .slide { width: 100%; height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; box-sizing: border-box; padding: 10px; }
  img { max-width: 100%; max-height: 6.9in; width: auto; height: auto; object-fit: contain; display: block; border: 1px solid #DCE7F3; border-radius: 6px; }
</style>
</head>
<body>
  <div class="slide">
    <img src="${imgData}" alt="${title}" />
  </div>
</body>
</html>`;
      const blob = new Blob([slideHtml], { type: 'application/vnd.ms-powerpoint;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${activeDash.dashboard_id || 'sac_dashboard'}.ppt`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setIsExporting(false);
    }
  };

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

  const openChartEditor = (cw) => {
    const ov = localChartOverrides[cw.widget_id] || {};
    const ch = cw.chart || {};
    setEditingChart({
      widget_id: cw.widget_id,
      draft: {
        title: ov.title ?? ch.title ?? '',
        source_model_id: ov.source_model_id ?? cw.source_model_id ?? addedModelIds[0] ?? '',
        chart_type: ov.chart_type ?? ch.chart_type ?? 'bar_column',
        measure: ov.measure ?? ch.measure ?? '',
        secondary_measure: ov.secondary_measure ?? ch.secondary_measure ?? '',
        dimension: (ov.dimensions ?? ch.dimensions ?? [])[0] || '',
        aggregation: ov.aggregation ?? ch.aggregation ?? 'SUM',
        color: ov.color ?? SAC_THEME.primary,
      },
    });
  };

  const renderChartWidget = (cw) => {
    const ov = localChartOverrides[cw.widget_id] || {};
    const ch = { ...cw.chart, ...ov };
    const sourceId = ov.source_model_id || cw.source_model_id;
    const rows = getRowsForModel(sourceId);
    const mAn = getAnalysisForModel(sourceId);
    const mSem = resolveModelSemantics(mAn?.classified_model, { kpis: [] });
    const mCrcy = detectCurrency(rows, mSem);
    const dim = ch.dimensions?.[0];
    const meas = resolveNonZeroMeasure(rows, ch.measure);
    const secMeas = ch.secondary_measure ? resolveNonZeroMeasure(rows, ch.secondary_measure) : undefined;
    const chartColor = ov.color || SAC_THEME.primary;
    const canCrossFilter = Boolean(dim && filterSlots.some((s) => s.field === dim));

    const rankMode = ov.rankMode || 'all';
    const isTable = ch.chart_type === 'table';

    const editBtn = (
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
        <select
          value={rankMode}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => {
            e.stopPropagation();
            const val = e.target.value;
            setLocalChartOverrides((prev) => ({
              ...prev,
              [cw.widget_id]: { ...(prev[cw.widget_id] || {}), rankMode: val },
            }));
          }}
          title={isTable ? 'Filter Top 10, Top 5, or Bottom 5' : 'Filter Top 5, Bottom 5, or All'}
          style={{
            padding: '2px 6px',
            fontSize: '0.7rem',
            fontWeight: 600,
            color: rankMode === 'all' ? '#475569' : '#0F766E',
            background: rankMode === 'all' ? '#F8FAFC' : '#F0FDFA',
            border: `1px solid ${rankMode === 'all' ? '#CBD5E1' : '#99F6E4'}`,
            borderRadius: '4px',
            cursor: 'pointer',
          }}
        >
          <option value="all">{isTable ? 'Top 10' : 'All'}</option>
          <option value="top5">Top 5</option>
          <option value="bottom5">Bottom 5</option>
        </select>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            openChartEditor(cw);
          }}
          title="Edit chart title, source, measures, dimensions, type, or color"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            padding: '2px 8px',
            fontSize: '0.7rem',
            fontWeight: 600,
            color: '#1769C2',
            background: '#EFF6FF',
            border: '1px solid #BFDBFE',
            borderRadius: '4px',
            cursor: 'pointer',
          }}
        >
          <Pencil size={11} /> Edit
        </button>
      </div>
    );

    if (!rows.length || !meas) {
      return <ChartCard key={cw.widget_id} title={ch.title} subtitle={sourceId} empty={true} height={260} headerExtra={editBtn} />;
    }

    if (ch.chart_type === 'table') {
      const cols = [...(ch.dimensions || []).slice(0, 3), meas, ...(secMeas ? [secMeas] : [])].map((f) => ({
        key: f,
        label: f,
        align: f === meas || f === secMeas ? 'right' : 'left',
        numeric: f === meas || f === secMeas,
        render: (f === meas || f === secMeas) ? (v) => fmtNumber(v, 2) : undefined,
      }));
      let tableRows = rows;
      if (rankMode === 'top5') {
        tableRows = [...rows].sort((a, b) => (Number(b?.[meas]) || 0) - (Number(a?.[meas]) || 0)).slice(0, 5);
      } else if (rankMode === 'bottom5') {
        tableRows = [...rows].sort((a, b) => (Number(a?.[meas]) || 0) - (Number(b?.[meas]) || 0)).slice(0, 5);
      } else {
        tableRows = [...rows].sort((a, b) => (Number(b?.[meas]) || 0) - (Number(a?.[meas]) || 0)).slice(0, 10);
      }
      return (
        <AnalyticalTable
          key={cw.widget_id}
          title={ch.title}
          subtitle={`${sourceId} • ${rows.length} rows`}
          height={260}
          columns={cols}
          rows={tableRows}
          headerExtra={editBtn}
        />
      );
    }

    const grouped = dim ? Array.from(groupRowsBy(rows, dim).entries()) : [['All', rows]];
    const aggFn = (bucket, field) => (ch.aggregation === 'AVG' ? avgField(bucket, field) : sumField(bucket, field));
    let sorted;
    if (rankMode === 'top5') {
      sorted = grouped
        .map(([k, b]) => [k, b, aggFn(b, meas)])
        .sort((a, b) => b[2] - a[2])
        .slice(0, 5)
        .map(([k, b]) => [k, b]);
    } else if (rankMode === 'bottom5') {
      sorted = grouped
        .map(([k, b]) => [k, b, aggFn(b, meas)])
        .sort((a, b) => a[2] - b[2])
        .slice(0, 5)
        .map(([k, b]) => [k, b]);
    } else {
      sorted = dim && (dim.toLowerCase().includes('month') || dim.toLowerCase().includes('quarter'))
        ? grouped.sort((a, b) => a[0].localeCompare(b[0]))
        : grouped
            .map(([k, b]) => [k, b, aggFn(b, meas)])
            .sort((a, b) => b[2] - a[2])
            .slice(0, 12)
            .map(([k, b]) => [k, b]);
    }

    const labels = sorted.map(([k]) => k);
    const vals1 = sorted.map(([, b]) => Number(aggFn(b, meas).toFixed(2)));
    const vals2 = secMeas ? sorted.map(([, b]) => Number(sumField(b, secMeas).toFixed(2))) : [];

    if (ch.chart_type === 'donut' || ch.chart_type === 'pie') {
      const total = vals1.reduce((a, b) => a + b, 0);
      const donutData = labels.map((name, i) => ({ name, value: vals1[i] }));
      const donutOpt = buildDonutOption(donutData, fmtCompactCurrency(total, mCrcy), { innerRadius: '56%', outerRadius: '82%' });
      if (ov.color && donutOpt?.series?.[0]?.data?.[0]) {
        donutOpt.color = [chartColor, ...SAC_THEME.series.filter((c) => c !== chartColor)];
      }
      return (
        <ChartCard key={cw.widget_id} title={ch.title} subtitle={`${sourceId} • ${ch.sac_display_name}`} sacType={ch.chart_type} height={260} interactive={canCrossFilter} headerExtra={editBtn}>
          <ReactECharts
            option={donutOpt}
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
      option = buildLineOption(labels, [{ name: meas, data: vals1, color: chartColor }], { currency: mCrcy });
    } else if (ch.chart_type === 'combination_column_line' && secMeas) {
      option = buildComboOption(labels, meas, vals1, secMeas, vals2, { currency: mCrcy });
      if (ov.color && option?.series?.[0]) option.series[0].itemStyle = { color: chartColor };
    } else if (ch.chart_type === 'waterfall') {
      const total = vals1.reduce((a, b) => a + b, 0);
      option = buildWaterfallOption(
        [...labels.slice(0, 6).map((l, i) => ({ label: l, value: vals1[i], type: 'plus' })), { label: 'Total', value: total, type: 'total' }],
        { currency: mCrcy },
      );
    } else if (ch.chart_type === 'stacked_bar_column') {
      option = buildStacked100BarOption(labels, [{ name: meas, data: vals1, color: chartColor }]);
    } else if (labels.length > 5 && !String(dim || '').toLowerCase().includes('month')) {
      option = buildHorizontalBarOption(labels, vals1, { currency: mCrcy, highlightTop: true, color: chartColor });
      if (ov.color && option?.series?.[0]) option.series[0].itemStyle = { color: chartColor };
    } else {
      option = buildColumnOption(labels, [{ name: meas, data: vals1, color: chartColor }], { currency: mCrcy, showAvgLine: true });
    }

    return (
      <ChartCard
        key={cw.widget_id}
        title={ch.title}
        subtitle={`${sourceId} • ${ch.sac_display_name}`}
        sacType={ch.chart_type}
        height={260}
        interactive={canCrossFilter}
        headerExtra={editBtn}
        option={option}
        onChartClick={canCrossFilter ? (p) => toggleFilterByField(dim, labels[p?.dataIndex] ?? p?.name) : null}
      />
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0, width: '100%', height: '100%', overflow: 'hidden' }}>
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
          onExportPdf={handleExportPdf}
          onExportPpt={handleExportPpt}
          isExporting={isExporting}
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
                    const mAn = getAnalysisForModel(kw.source_model_id);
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

              {/* 2-row symmetric chart grid (2 or 3 charts per row) */}
              {(() => {
                const charts = activeDash.chart_widgets || [];
                const colsPerRow = charts.length <= 2 ? Math.max(1, charts.length) : charts.length <= 4 ? 2 : Math.ceil(charts.length / 2);
                return (
                  <div style={{ display: 'grid', gridTemplateColumns: `repeat(${colsPerRow}, minmax(0, 1fr))`, gap: '14px' }}>
                    {charts.map((cw) => (
                      <div key={cw.widget_id} style={{ minWidth: 0 }}>
                        {renderChartWidget(cw)}
                      </div>
                    ))}
                  </div>
                );
              })()}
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

      {editingChart && (() => {
        const d = editingChart.draft;
        const srcAnalysis = getAnalysisForModel(d.source_model_id);
        const srcModel = srcAnalysis?.classified_model;
        const srcMeasures = (srcModel?.measures || []).filter((m) => !m.is_hidden);
        const srcDims = [
          ...(srcModel?.time_dimensions || []).filter((x) => !x.is_hidden),
          ...(srcModel?.dimensions || []).filter((x) => !x.is_hidden),
        ];
        const updateDraft = (patch) => setEditingChart((prev) => ({ ...prev, draft: { ...prev.draft, ...patch } }));

        return (
          <div
            onClick={() => setEditingChart(null)}
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(15, 23, 42, 0.5)',
              backdropFilter: 'blur(2px)',
              zIndex: 1100,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '16px',
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                width: '94vw',
                maxWidth: '520px',
                background: '#FFFFFF',
                borderRadius: '12px',
                boxShadow: '0 20px 44px rgba(15, 23, 42, 0.25)',
                border: '1px solid #DCE7F3',
                overflow: 'hidden',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 18px', borderBottom: '1px solid #E2ECF5', background: '#F8FBFF' }}>
                <h3 style={{ margin: 0, fontSize: '1rem', color: '#163A5F' }}>Edit Chart Configuration</h3>
                <button type="button" onClick={() => setEditingChart(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748B' }}>
                  <X size={18} />
                </button>
              </div>

              <div style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: '12px', maxHeight: '72vh', overflowY: 'auto' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>Chart Title</label>
                  <input
                    type="text"
                    className="demo-search"
                    style={{ width: '100%' }}
                    value={d.title}
                    onChange={(e) => updateDraft({ title: e.target.value })}
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>Source CDS View (Added Models)</label>
                    <select
                      className="demo-search"
                      style={{ width: '100%' }}
                      value={d.source_model_id}
                      onChange={(e) => {
                        const nextSrc = e.target.value;
                        const nextCm = getAnalysisForModel(nextSrc)?.classified_model;
                        const nextMeas = (nextCm?.measures || []).filter((m) => !m.is_hidden);
                        const nextDims = [
                          ...(nextCm?.time_dimensions || []).filter((x) => !x.is_hidden),
                          ...(nextCm?.dimensions || []).filter((x) => !x.is_hidden),
                        ];
                        updateDraft({
                          source_model_id: nextSrc,
                          measure: nextMeas.some((m) => m.technical_name === d.measure) ? d.measure : (nextMeas[0]?.technical_name || ''),
                          secondary_measure: nextMeas.some((m) => m.technical_name === d.secondary_measure) ? d.secondary_measure : '',
                          dimension: nextDims.some((x) => x.technical_name === d.dimension) ? d.dimension : (nextDims[0]?.technical_name || ''),
                        });
                      }}
                    >
                      {addedModelIds.map((mid) => (
                        <option key={mid} value={mid}>{mid}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>Chart Type</label>
                    <select
                      className="demo-search"
                      style={{ width: '100%' }}
                      value={d.chart_type}
                      onChange={(e) => updateDraft({ chart_type: e.target.value })}
                    >
                      {CHART_TYPE_CHOICES.map((c) => (
                        <option key={c.id} value={c.id}>{c.label}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>Primary Measure</label>
                    <select
                      className="demo-search"
                      style={{ width: '100%' }}
                      value={d.measure}
                      onChange={(e) => updateDraft({ measure: e.target.value })}
                    >
                      {srcMeasures.map((m) => (
                        <option key={m.technical_name} value={m.technical_name}>{m.label || m.technical_name}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>Secondary Measure</label>
                    <select
                      className="demo-search"
                      style={{ width: '100%' }}
                      value={d.secondary_measure}
                      onChange={(e) => updateDraft({ secondary_measure: e.target.value })}
                    >
                      <option value="">None</option>
                      {srcMeasures.map((m) => (
                        <option key={m.technical_name} value={m.technical_name}>{m.label || m.technical_name}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>Dimension</label>
                    <select
                      className="demo-search"
                      style={{ width: '100%' }}
                      value={d.dimension}
                      onChange={(e) => updateDraft({ dimension: e.target.value })}
                    >
                      {srcDims.map((x) => (
                        <option key={x.technical_name} value={x.technical_name}>{x.label || x.technical_name}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>Aggregation</label>
                    <select
                      className="demo-search"
                      style={{ width: '100%' }}
                      value={d.aggregation}
                      onChange={(e) => updateDraft({ aggregation: e.target.value })}
                    >
                      {['SUM', 'AVG', 'COUNT', 'MIN', 'MAX'].map((a) => (
                        <option key={a} value={a}>{a}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>Series Color</label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    {COLOR_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => updateDraft({ color: hex })}
                        aria-label={`Select color ${hex}`}
                        style={{
                          width: '24px',
                          height: '24px',
                          borderRadius: '50%',
                          background: hex,
                          border: d.color === hex ? '2px solid #0F172A' : '2px solid transparent',
                          cursor: 'pointer',
                        }}
                      />
                    ))}
                    <input
                      type="color"
                      value={d.color}
                      onChange={(e) => updateDraft({ color: e.target.value })}
                      title="Custom color"
                      style={{ width: '32px', height: '26px', border: '1px solid #CBD5E1', borderRadius: '4px', padding: 0, cursor: 'pointer' }}
                    />
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', padding: '12px 18px', borderTop: '1px solid #E2ECF5', background: '#F8FAFC' }}>
                <button
                  type="button"
                  className="sac-topn-btn"
                  onClick={() => {
                    setLocalChartOverrides((prev) => {
                      const next = { ...prev };
                      delete next[editingChart.widget_id];
                      return next;
                    });
                    setEditingChart(null);
                  }}
                >
                  Reset
                </button>
                <button type="button" className="sac-topn-btn" onClick={() => setEditingChart(null)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn-generate"
                  style={{ padding: '6px 14px', fontSize: '0.82rem' }}
                  onClick={() => {
                    setLocalChartOverrides((prev) => ({
                      ...prev,
                      [editingChart.widget_id]: {
                        title: d.title,
                        source_model_id: d.source_model_id,
                        chart_type: d.chart_type,
                        measure: d.measure,
                        secondary_measure: d.secondary_measure || null,
                        dimensions: d.dimension ? [d.dimension] : [],
                        aggregation: d.aggregation,
                        color: d.color,
                        sac_display_name: CHART_TYPE_CHOICES.find((c) => c.id === d.chart_type)?.label || d.chart_type,
                      },
                    }));
                    setEditingChart(null);
                  }}
                >
                  Apply Changes
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};

export default GeneratedDashboardsView;
