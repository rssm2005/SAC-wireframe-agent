import { useState, useMemo } from 'react';
import { Lightbulb, ShieldCheck, Download, ArrowLeft, Info, X } from 'lucide-react';
import ReactECharts from 'echarts-for-react';
import {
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
import { evaluateComparison } from '../../utils/comparativeAnalytics';
import {
  toggleLinkedSelection,
  clearLinkedField,
  countLinkedSelections,
  filterRowsByLinkedSelections,
} from '../../utils/linkedAnalysisManager';
import {
  buildColumnOption,
  buildLineOption,
  buildComboOption,
  buildHorizontalBarOption,
  buildDonutOption,
  buildWaterfallOption,
  formatMonthAxisLabel,
} from '../sac/sacChartOptions';
import DashboardHeader from '../sac/DashboardHeader';
import DynamicLLMFilterBar from './DynamicLLMFilterBar';
import KPIGrid from '../sac/KPIGrid';
import KPICard from '../sac/KPICard';
import ChartCard from '../sac/ChartCard';
import Heatmap from '../sac/Heatmap';
import FitAnalyticalTable from '../sac/FitAnalyticalTable';
import DashboardFooter from '../sac/DashboardFooter';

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

function evaluateKpiOnRows(rows, kpi) {
  if (!rows.length || !kpi.measures?.length) return null;
  const agg = (kpi.aggregation || 'SUM').toUpperCase();
  const titleLow = String(kpi.title || '').toLowerCase();
  const formula = String(kpi.formula || '');
  const m0 = resolveNonZeroMeasure(rows, kpi.measures[0]);
  const m1 = kpi.measures[1] ? resolveNonZeroMeasure(rows, kpi.measures[1]) : undefined;

  if (m1) {
    const s0 = sumField(rows, m0);
    const s1 = sumField(rows, m1);
    // Gross Margin % = (SUM(rev) - SUM(cost)) / SUM(rev) * 100
    if ((formula.includes('-') && formula.includes('/') && formula.includes('100')) || (titleLow.includes('margin') && titleLow.includes('%'))) {
      return s0 !== 0 ? ((s0 - s1) / s0) * 100 : 0;
    }
    // Gross Profit = SUM(rev) - SUM(cost)
    if ((formula.includes('-') && !formula.includes('/')) || titleLow.includes('gross profit')) {
      return s0 - s1;
    }
    // Ratios / Averages (e.g., ASP = SUM(rev) / SUM(qty), AOV = SUM(rev) / COUNT)
    if (formula.includes('/')) {
      const m1IsCount = String(m1 || '').toLowerCase().includes('count');
      const denom = m1IsCount ? sumField(rows, m1) : s1;
      return denom !== 0 ? s0 / denom : 0;
    }
  }

  const m0Low = String(m0 || '').toLowerCase();
  // NEVER sum row-level percentages/margins — always recalculate from aggregated base measures!
  if ((titleLow.includes('margin') && titleLow.includes('%')) || m0Low.includes('grossmarginpercentage')) {
    if (rows[0]?.NetAmount !== undefined && rows[0]?.CostAmount !== undefined) {
      const sNet = sumField(rows, 'NetAmount');
      const sCost = sumField(rows, 'CostAmount');
      return sNet !== 0 ? ((sNet - sCost) / sNet) * 100 : 0;
    }
    return avgField(rows, m0);
  }
  if (m0Low.includes('percentage') || m0Low.includes('rate')) {
    return avgField(rows, m0);
  }

  if (agg === 'COUNT') return rows.length;
  if (agg === 'COUNT_DISTINCT') {
    // Numeric indicator/count columns (0/1 flags) should be SUMmed, not distinct-counted!
    if (m0Low.endsWith('count')) {
      const docIdCol = m0Low.includes('billing') && rows[0]?.BillingDocument !== undefined
        ? 'BillingDocument'
        : m0Low.includes('order') && rows[0]?.SalesOrder !== undefined
          ? 'SalesOrder'
          : null;
      return docIdCol ? countDistinct(rows, docIdCol) : sumField(rows, m0);
    }
    return countDistinct(rows, m0);
  }
  if (agg === 'AVG') return avgField(rows, m0);
  return sumField(rows, m0);
}

const LLMBlueprintDashboard = ({
  blueprint,
  modelAnalyses = {},
  onBack,
}) => {
  const [lineageMode, setLineageMode] = useState('exploratory');
  const [activeFilters, setActiveFilters] = useState({});
  const [linkedSelections, setLinkedSelections] = useState({});
  const [showRationale, setShowRationale] = useState(true);
  const [showTechDetails, setShowTechDetails] = useState(false);
  const [showDetailTables, setShowDetailTables] = useState(false);
  const [inspectedComp, setInspectedComp] = useState(null);

  const primaryModelId = blueprint?.source_models?.[0] || '';
  const primaryAnalysis = useMemo(() => {
    if (!primaryModelId) return Object.values(modelAnalyses)[0];
    if (modelAnalyses[primaryModelId]) return modelAnalyses[primaryModelId];
    const matchedKey = Object.keys(modelAnalyses).find(
      (k) => k.toLowerCase() === primaryModelId.toLowerCase(),
    );
    return matchedKey ? modelAnalyses[matchedKey] : Object.values(modelAnalyses)[0];
  }, [modelAnalyses, primaryModelId]);
  const sem = useMemo(
    () => resolveModelSemantics(primaryAnalysis?.classified_model, { kpis: [] }),
    [primaryAnalysis],
  );
  const allRows = useMemo(
    () => (lineageMode === 'actual' ? (primaryAnalysis?.actual_rows || []) : (primaryAnalysis?.exploratory_rows || [])),
    [primaryAnalysis, lineageMode],
  );
  const llmFilters = useMemo(() => blueprint?.filters || [], [blueprint]);
  const optionsByField = useMemo(() => {
    const map = {};
    llmFilters.forEach((f) => {
      const vals = new Set();
      allRows.forEach((r) => {
        const v = r?.[f.field];
        if (v !== null && v !== undefined && v !== '') vals.add(String(v));
      });
      map[f.field] = Array.from(vals).sort();
    });
    return map;
  }, [llmFilters, allRows]);

  const applyLlmFilters = (rows) => {
    const entries = llmFilters.filter((f) => {
      const v = activeFilters[f.filter_id];
      return Array.isArray(v) ? v.length > 0 : Boolean(v && v !== 'ALL');
    });
    if (!entries.length) return rows;
    return rows.filter((r) =>
      entries.every((f) => {
        const sel = activeFilters[f.filter_id];
        const cell = String(r?.[f.field] ?? '');
        return Array.isArray(sel) ? sel.includes(cell) : cell === String(sel);
      }),
    );
  };

  const filteredRows = useMemo(
    () => applyLlmFilters(allRows),
    [allRows, llmFilters, activeFilters], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const currency = useMemo(() => detectCurrency(filteredRows.length ? filteredRows : allRows, sem), [filteredRows, allRows, sem]);

  if (!blueprint) return null;

  const getAnalysisForModel = (modelId) => {
    if (!modelId) return primaryAnalysis;
    if (modelAnalyses[modelId]) return modelAnalyses[modelId];
    const matched = Object.keys(modelAnalyses).find(
      (k) => k.toLowerCase() === String(modelId).toLowerCase(),
    );
    return matched ? modelAnalyses[matched] : primaryAnalysis;
  };

  const getRows = (modelId, comp = null) => {
    const an = getAnalysisForModel(modelId);
    if (!an) return [];
    const base = lineageMode === 'actual' ? (an.actual_rows || []) : (an.exploratory_rows || []);
    return filterRowsByLinkedSelections(applyLlmFilters(base), linkedSelections, comp);
  };

  const toggleFilterByField = (fieldName, value) => {
    if (!fieldName || value == null) return;
    setLinkedSelections((prev) => toggleLinkedSelection(prev, fieldName, value, { multi: true }));
  };

  const activeLinkedCount = countLinkedSelections(linkedSelections);

  const handleExport = () => {
    const blob = new Blob([JSON.stringify(blueprint, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${blueprint.blueprint_id}_v${blueprint.blueprint_version || '3.0.0'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderComponent = (comp) => {
    const rows = getRows(comp.source_model_id, comp);
    const m0 = resolveNonZeroMeasure(rows, comp.measures?.[0]);
    const m1 = resolveNonZeroMeasure(rows, comp.measures?.[1]);
    const d0 = comp.dimensions?.[0];

    // HEATMAP
    if (comp.component_type === 'heatmap') {
      const rDim = comp.row_dimensions?.[0] || comp.dimensions?.[0];
      const cDim = comp.column_dimensions?.[0] || comp.dimensions?.[1];
      if (!rDim || !cDim || !m0 || !rows.length) {
        return <Heatmap title={comp.title} subtitle={comp.subtitle} height={comp.height_px} unavailable={true} unavailableMessage="Required matrix dimensions unavailable." />;
      }
      const allY = Array.from(new Set(rows.map((r) => String(r[rDim] ?? 'N/A'))));
      const allX = Array.from(new Set(rows.map((r) => String(r[cDim] ?? 'N/A'))));
      // Smart Top-N capping for readable, uncrowded heatmap cells (full data stays in Detail Table)
      const rankDim = (arr, dim) => arr
        .map((k) => [k, rows.filter((r) => String(r[dim] ?? 'N/A') === k).reduce((a, r) => a + Math.abs(Number(r[m0]) || 0), 0)])
        .sort((a, b) => b[1] - a[1])
        .map(([k]) => k);
      const maxRows = 7;
      const maxCols = 6;
      const yLabels = allY.length > maxRows ? rankDim(allY, rDim).slice(0, maxRows) : allY.sort();
      const xLabels = allX.length > maxCols ? rankDim(allX, cDim).slice(0, maxCols) : allX.sort();
      const wasCapped = allY.length > maxRows || allX.length > maxCols;
      const yearDim = rows[0]?.CalendarYear !== undefined ? 'CalendarYear' : null;
      const years = yearDim ? Array.from(new Set(rows.map((r) => String(r[yearDim])))).sort() : [];
      const hasYoY = years.length >= 2;
      const curYear = hasYoY ? years[years.length - 1] : null;
      const prevYear = hasYoY ? years[years.length - 2] : null;

      const isSinglePctMetric = Boolean(
        !m1 && (
          String(m0 || '').toLowerCase().includes('pct')
          || String(m0 || '').toLowerCase().includes('percent')
          || String(m0 || '').toLowerCase().includes('rate')
          || String(m0 || '').toLowerCase().includes('margin')
          || String(m0 || '').toLowerCase().includes('days')
          || String(m0 || '').toLowerCase().includes('price')
          || comp.conditional_formatting?.unit === '%'
        ),
      );
      const calcBucketVal = (b) => {
        if (!b.length) return null;
        if (m1) {
          const s0 = sumField(b, m0);
          const s1 = sumField(b, m1);
          return s0 !== 0 ? ((s0 - s1) / s0) * 100 : null;
        }
        // Recalculate margin % from aggregated NetAmount & CostAmount if present (never SUM row %)
        if (String(m0 || '').toLowerCase().includes('margin') && b[0]?.NetAmount !== undefined && b[0]?.CostAmount !== undefined) {
          const sNet = sumField(b, 'NetAmount');
          const sCost = sumField(b, 'CostAmount');
          return sNet !== 0 ? ((sNet - sCost) / sNet) * 100 : null;
        }
        return isSinglePctMetric ? avgField(b, m0) : sumField(b, m0);
      };

      const data = [];
      const cellMeta = {};
      let hasNegValues = false;
      yLabels.forEach((yv, yi) => {
        xLabels.forEach((xv, xi) => {
          const b = rows.filter((r) => String(r[rDim] ?? 'N/A') === yv && String(r[cDim] ?? 'N/A') === xv);
          if (!b.length) return;
          const curBucket = hasYoY ? b.filter((r) => String(r[yearDim]) === curYear) : b;
          const prevBucket = hasYoY ? b.filter((r) => String(r[yearDim]) === prevYear) : [];
          const val = calcBucketVal(curBucket);
          if (val === null) return;
          if (val < 0) hasNegValues = true;
          const prevVal = hasYoY ? calcBucketVal(prevBucket) : null;
          data.push([xi, yi, Number(val.toFixed(1))]);
          if (prevVal !== null) {
            const isPctView = Boolean(m1 || isSinglePctMetric);
            // Suppress absurd % swings caused by near-zero currency baselines (baseline still shown in tooltip!)
            const baselineTooSmall = !isPctView && Math.abs(prevVal) < 500;
            const cmp = baselineTooSmall
              ? { hasComparison: false }
              : evaluateComparison(m1 ? 'Gross Margin %' : m0, val, prevVal, { isPercentage: isPctView });
            cellMeta[`${xi}_${yi}`] = {
              baseline: Number(prevVal.toFixed(1)),
              varianceLabel: cmp.hasComparison ? cmp.label : '',
              status: cmp.hasComparison ? cmp.status : 'neutral',
              color: cmp.hasComparison ? cmp.color : '#64748B',
            };
          }
        });
      });
      const hmNotes = [
        comp.expected_insight || comp.selection_rationale,
        wasCapped ? `Showing Top ${yLabels.length} × Top ${xLabels.length} categories for readability.` : '',
        hasNegValues ? 'Negative values reflect genuine returns / credit memos.' : '',
      ].filter(Boolean).join(' · ');
      return (
        <Heatmap
          title={comp.title}
          subtitle={
            [
              hasYoY ? `${comp.subtitle || ''} • ${curYear} vs ${prevYear}`.replace(/^ • /, '') : comp.subtitle,
              comp.conditional_formatting?.legend_label || '',
            ].filter(Boolean).join(' · ')
          }
          height={comp.height_px}
          xLabels={xLabels}
          yLabels={yLabels}
          data={data}
          cellMeta={Object.keys(cellMeta).length ? cellMeta : null}
          conditionalFormatting={comp.conditional_formatting}
          onCellClick={comp.linked_analysis_enabled !== false ? ({ xLabel, yLabel }) => {
            if (rDim && yLabel) toggleFilterByField(rDim, yLabel);
            else if (cDim && xLabel) toggleFilterByField(cDim, xLabel);
          } : null}
          valueFormatter={(v) => (m1 || isSinglePctMetric ? `${v.toFixed(1)}${comp.conditional_formatting?.unit === '%' || m1 ? '%' : ''}` : fmtCompactCurrency(v, currency))}
          footerNote={hmNotes}
        />
      );
    }

    // TABLES (First-Class Fit-to-Container, Zero Horizontal Scroll!)
    if (comp.component_type === 'table' || comp.component_type === 'scorecard' || comp.component_type === 'reconciliation_table') {
      const groupDims = comp.row_dimensions?.length ? comp.row_dimensions : comp.dimensions;
      const keyFn = (r) => groupDims.map((d) => String(r[d] ?? '—')).join(' | ');
      const map = new Map();
      rows.forEach((r) => {
        const k = keyFn(r);
        if (!map.has(k)) map.set(k, []);
        map.get(k).push(r);
      });

      const tableRows = Array.from(map.entries()).map(([, bucket]) => {
        const out = { __docs: bucket.length };
        groupDims.forEach((d) => { out[d] = bucket[0]?.[d] ?? '—'; });
        comp.measures.forEach((m) => { out[m] = sumField(bucket, m); });
        if (m0 && m1 && (m1.toLowerCase().includes('cost') || m0.toLowerCase().includes('net'))) {
          const s0 = sumField(bucket, m0);
          const s1 = sumField(bucket, m1);
          out.__gmPct = s0 > 0 ? ((s0 - s1) / s0) * 100 : 0;
        }
        return out;
      });
      if (m0) tableRows.sort((a, b) => (Number(b[m0]) || 0) - (Number(a[m0]) || 0));

      const cols = [
        ...groupDims.map((d) => ({ key: d, label: d, align: 'left', widthWeight: 1.4 })),
        ...(comp.component_type === 'reconciliation_table' ? [{ key: '__docs', label: 'Lines', numeric: true, align: 'right', compact: true }] : []),
        ...comp.measures.map((m) => ({
          key: m,
          label: m,
          numeric: true,
          align: 'right',
          render: (v) => fmtCompactCurrency(v, currency),
        })),
      ];
      if (tableRows.length && tableRows[0].__gmPct !== undefined) {
        cols.push({
          key: '__gmPct',
          label: 'GM %',
          numeric: true,
          align: 'right',
          compact: true,
          render: (v) => (
            <span className={`sac-cond-badge ${v >= 35 ? 'pos' : v >= 25 ? 'warn' : 'neg'}`}>
              {Number(v).toFixed(1)}%
            </span>
          ),
        });
      }

      const totalRow = { __docs: rows.length };
      if (groupDims[0]) totalRow[groupDims[0]] = 'Total';
      comp.measures.forEach((m) => { totalRow[m] = sumField(rows, m); });
      if (tableRows.length && tableRows[0].__gmPct !== undefined && m0 && m1) {
        const s0 = sumField(rows, m0);
        const s1 = sumField(rows, m1);
        totalRow.__gmPct = s0 > 0 ? ((s0 - s1) / s0) * 100 : 0;
      }

      return (
        <FitAnalyticalTable
          title={comp.title}
          subtitle={comp.subtitle}
          height={Math.max(280, comp.height_px || 280)}
          columns={cols}
          rows={tableRows}
          totalRow={totalRow}
          exportName={`${comp.component_id}.csv`}
          footerNote={comp.expected_insight || comp.selection_rationale}
          onRowClick={groupDims[0] && comp.linked_analysis_enabled !== false ? (r) => toggleFilterByField(groupDims[0], r[groupDims[0]]) : null}
        />
      );
    }

    // CHARTS (SAC-Verified Registry Only)
    const grouped = d0 ? Array.from(groupRowsBy(rows, d0).entries()) : [['All', rows]];
    const sorted = d0 && (d0.toLowerCase().includes('month') || d0.toLowerCase().includes('quarter'))
      ? grouped.sort((a, b) => a[0].localeCompare(b[0]))
      : grouped
          .map(([k, b]) => [k, b, sumField(b, m0)])
          .sort((a, b) => b[2] - a[2])
          .slice(0, 12)
          .map(([k, b]) => [k, b]);

    const labels = sorted.map(([k]) => k);
    const displayLabels = sorted.map(([k]) => formatMonthAxisLabel(k, d0));
    const v1 = sorted.map(([, b]) => Number(sumField(b, m0).toFixed(2)));
    const v2 = m1 ? sorted.map(([, b]) => Number(avgField(b, m1).toFixed(2))) : [];
    const canFilter = Boolean(d0 && comp.linked_analysis_enabled !== false);

    const renderInfoBtn = (c) => (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setInspectedComp(c);
        }}
        title="Inspect AI chart design reasoning"
        aria-label={`Inspect design reasoning for ${c.title}`}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: '20px',
          height: '20px',
          borderRadius: '50%',
          border: '1px solid #DCE6F1',
          background: '#F4F8FD',
          color: '#1769C2',
          cursor: 'pointer',
          padding: 0,
        }}
      >
        <Info size={11} />
      </button>
    );

    if (comp.chart_type === 'donut' || comp.chart_type === 'pie') {
      const total = v1.reduce((a, b) => a + b, 0);
      return (
        <ChartCard
          title={comp.title}
          subtitle={comp.subtitle}
          sacType={comp.chart_type}
          height={comp.height_px}
          interactive={canFilter}
          headerExtra={renderInfoBtn(comp)}
          footerNote={comp.expected_insight || comp.selection_rationale}
        >
          <ReactECharts
            option={buildDonutOption(labels.map((name, i) => ({ name, value: v1[i] })), fmtCompactCurrency(total, currency), { innerRadius: '56%', outerRadius: '82%' })}
            notMerge={true}
            style={{ height: '100%', width: '100%' }}
            opts={{ renderer: 'svg' }}
            onEvents={canFilter ? { click: (p) => toggleFilterByField(d0, p?.name) } : undefined}
          />
        </ChartCard>
      );
    }

    let opt;
    if (comp.chart_type === 'line' || comp.chart_type === 'area') {
      const seriesList = comp.measures.map((mName, idx) => ({
        name: mName,
        data: sorted.map(([, b]) => Number(sumField(b, mName).toFixed(2))),
        color: SAC_THEME.series[idx % SAC_THEME.series.length],
      }));
      opt = buildLineOption(displayLabels, seriesList, { currency });
    } else if (comp.chart_type === 'combination_column_line' && m1) {
      opt = buildComboOption(displayLabels, m0, v1, m1, v2, { currency });
    } else if (comp.chart_type === 'waterfall') {
      opt = buildWaterfallOption(
        [...displayLabels.slice(0, 6).map((l, i) => ({ label: l, value: v1[i], type: 'plus' })), { label: 'Total', value: v1.reduce((a, b) => a + b, 0), type: 'total' }],
        { currency },
      );
    } else if (labels.length > 5 && !String(d0 || '').toLowerCase().includes('month')) {
      // Compute real YoY variance annotations when 2+ CalendarYears exist (never fabricated!)
      let varianceMeta = null;
      if (rows.length && rows[0]?.CalendarYear !== undefined && comp.show_variance !== false && comp.annotation_position !== 'tooltip_only') {
        const yList = Array.from(new Set(rows.map((r) => String(r.CalendarYear)))).sort();
        if (yList.length >= 2) {
          const cy = yList[yList.length - 1];
          const py = yList[yList.length - 2];
          varianceMeta = sorted.map(([, b]) => {
            const curB = b.filter((r) => String(r.CalendarYear) === cy);
            const prevB = b.filter((r) => String(r.CalendarYear) === py);
            const cVal = sumField(curB, m0);
            const pVal = sumField(prevB, m0);
            if (Math.abs(pVal) < 500) return null;
            const cmp = evaluateComparison(m0, cVal, pVal);
            return cmp.hasComparison ? { label: cmp.label, status: cmp.status, color: cmp.color, baseline: pVal } : null;
          });
          if (!varianceMeta.some(Boolean)) varianceMeta = null;
        }
      }
      opt = buildHorizontalBarOption(labels, v1, { currency, highlightTop: true, varianceMeta });
    } else {
      opt = buildColumnOption(displayLabels, [{ name: m0, data: v1, color: SAC_THEME.primary }], { currency, showAvgLine: true });
    }

    return (
      <ChartCard
        title={comp.title}
        subtitle={comp.subtitle}
        sacType={comp.chart_type}
        height={comp.height_px}
        interactive={canFilter}
        selected={Boolean(d0 && linkedSelections[d0]?.length)}
        headerExtra={renderInfoBtn(comp)}
        option={opt}
        footerNote={comp.business_insight || comp.expected_insight || comp.selection_rationale}
        onChartClick={canFilter ? (p) => toggleFilterByField(d0, labels[p?.dataIndex] ?? p?.name) : null}
      />
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0, width: '100%', height: '100%', overflow: 'hidden' }}>
      <div className="sac-shell">
        <DashboardHeader
          pageTitle={blueprint.dashboard_title}
          currency={currency}
          modelId={blueprint.source_models?.join(', ')}
          isDemo={true}
          recordCount={filteredRows.length}
          onBackToWorkflow={onBack}
          onExportJson={handleExport}
        />

        {/* Refined secondary metadata & utility strip (keeps technical IDs out of the executive header) */}
        <div className="sac-meta-strip">
          <div className="sac-meta-strip-left">
            <div className="sac-segmented">
              <button
                type="button"
                className={`sac-seg-btn ${lineageMode === 'actual' ? 'active' : ''}`}
                onClick={() => setLineageMode('actual')}
              >
                Actuals ({primaryAnalysis?.actual_rows?.length ?? 20})
              </button>
              <button
                type="button"
                className={`sac-seg-btn ${lineageMode === 'exploratory' ? 'active' : ''}`}
                onClick={() => setLineageMode('exploratory')}
              >
                Exploratory ({primaryAnalysis?.exploratory_rows?.length ?? 70})
              </button>
            </div>
            <button
              type="button"
              className={`sac-meta-toggle ${showTechDetails ? 'active' : ''}`}
              onClick={() => setShowTechDetails((v) => !v)}
            >
              <ShieldCheck size={12} />
              <span>Model Details</span>
            </button>
          </div>
          <div className="sac-meta-strip-right">
            <button
              type="button"
              className={`sac-meta-action ${showRationale ? 'active' : ''}`}
              onClick={() => setShowRationale((v) => !v)}
            >
              <Lightbulb size={12} />
              <span>{showRationale ? 'Hide' : 'Show'} Layout Notes</span>
            </button>
            {(blueprint.sections || []).some((s) => s.section_purpose === 'supporting_detail') && (
              <button
                type="button"
                className={`sac-meta-action ${showDetailTables ? 'active' : ''}`}
                onClick={() => setShowDetailTables((v) => !v)}
              >
                <span>{showDetailTables ? 'Hide' : 'Show'} Detail Table</span>
              </button>
            )}
            <button type="button" className="sac-meta-action" onClick={handleExport}>
              <Download size={12} />
              <span>Export JSON</span>
            </button>
            <button type="button" className="sac-meta-action" onClick={onBack}>
              <ArrowLeft size={12} />
              <span>Back</span>
            </button>
          </div>
        </div>

        {showTechDetails && (
          <div className="sac-tech-drawer">
            <span><strong>Blueprint:</strong> <code>{blueprint.blueprint_id}</code> (v{blueprint.blueprint_version})</span>
            <span><strong>Engine:</strong> <code>{blueprint.designed_by}</code></span>
            {blueprint.design_reference_version ? (
              <span><strong>Design Ref:</strong> <code>pptx-v{blueprint.design_reference_version}</code></span>
            ) : null}
            <span><strong>LLM Rows Sent:</strong> <strong>{blueprint.llm_isolation?.data_rows_sent_to_llm ?? 0}</strong></span>
            <span><strong>Source:</strong> <code>{blueprint.source_models?.join(', ')}</code></span>
          </div>
        )}

        <div className="sac-workspace-row">
          <div className={`sac-canvas density-${blueprint.visual_density || 'balanced'}`}>
            <div className="sac-page-heading-bar">
              <h1 className="sac-page-title">{blueprint.dashboard_title}</h1>
              <span className="sac-page-subtitle">{blueprint.dashboard_subtitle}</span>
            </div>

            <DynamicLLMFilterBar
              filterSpecs={llmFilters}
              filterLayout={blueprint.filter_layout}
              optionsByField={optionsByField}
              activeFilters={activeFilters}
              onChangeFilter={(filterId, val) => setActiveFilters((p) => ({ ...p, [filterId]: val }))}
              onClearFilters={() => {
                setActiveFilters({});
                setLinkedSelections({});
              }}
              filteredCount={filteredRows.length}
              totalCount={allRows.length}
            />

            {/* Global Linked Analysis Active Selection Chips */}
            {activeLinkedCount > 0 && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '6px',
                  padding: '6px 10px',
                  background: '#EAF3FC',
                  border: '1px solid #C8DDF0',
                  borderRadius: '6px',
                  fontSize: '0.72rem',
                  color: '#12345A',
                }}
              >
                <strong style={{ marginRight: '4px' }}>Linked Analysis ({activeLinkedCount}):</strong>
                {Object.entries(linkedSelections).map(([field, vals]) => (
                  <span
                    key={field}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      background: '#FFFFFF',
                      border: '1px solid #1769C2',
                      borderRadius: '999px',
                      padding: '2px 8px',
                      fontWeight: 600,
                      color: '#1769C2',
                    }}
                  >
                    {field}: {vals.join(', ')}
                    <button
                      type="button"
                      onClick={() => setLinkedSelections((prev) => clearLinkedField(prev, field))}
                      aria-label={`Clear linked filter ${field}`}
                      style={{ border: 'none', background: 'transparent', color: '#1769C2', cursor: 'pointer', padding: 0, lineHeight: 1, fontWeight: 700 }}
                    >
                      ×
                    </button>
                  </span>
                ))}
                <button
                  type="button"
                  onClick={() => setLinkedSelections({})}
                  style={{
                    marginLeft: 'auto',
                    border: '1px solid #1769C2',
                    background: '#FFFFFF',
                    color: '#1769C2',
                    borderRadius: '4px',
                    padding: '2px 8px',
                    fontSize: '0.68rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Clear All Linked
                </button>
              </div>
            )}

            {/* Dynamic LLM-Selected KPI Row (exact LLM count — no forced cap!) */}
            {blueprint.kpis?.length > 0 && (
              <KPIGrid count={blueprint.kpis.length}>
                {blueprint.kpis.map((kpi) => {
                  const rows = getRows(kpi.source_model_id, kpi);
                  const val = evaluateKpiOnRows(rows, kpi);
                  const isPctKpi = kpi.number_format === 'percent' || (String(kpi.title || '').toLowerCase().includes('margin') && String(kpi.title || '').toLowerCase().includes('%'));
                  const isIntKpi = kpi.number_format === 'integer' || (String(kpi.aggregation || '').toUpperCase() === 'COUNT_DISTINCT');
                  const fmt = val === null
                    ? 'Unavailable'
                    : isPctKpi
                      ? `${val.toFixed(1)}%`
                      : isIntKpi
                        ? fmtNumber(Math.round(val))
                        : kpi.number_format === 'days'
                          ? `${val.toFixed(1)} d`
                          : fmtCompactCurrency(val, currency);

                  const ymField = resolveModelSemantics(modelAnalyses[kpi.source_model_id]?.classified_model, { kpis: [] }).d.yearMonthDim?.technical_name;
                  let hist = [];
                  let momCmp = null;
                  if (ymField && rows.length) {
                    const g = groupRowsBy(rows, ymField);
                    const sortedKeys = Array.from(g.keys()).sort();
                    hist = sortedKeys.map((k) => evaluateKpiOnRows(g.get(k), kpi)).filter((n) => Number.isFinite(n));
                    if (hist.length >= 2) {
                      momCmp = evaluateComparison(kpi.title, hist[hist.length - 1], hist[hist.length - 2], { isPercentage: isPctKpi });
                    }
                  }
                  let yoyCmp = null;
                  if (rows.length && rows[0]?.CalendarYear !== undefined) {
                    const yg = groupRowsBy(rows, 'CalendarYear');
                    const yKeys = Array.from(yg.keys()).sort();
                    if (yKeys.length >= 2) {
                      const cy = evaluateKpiOnRows(yg.get(yKeys[yKeys.length - 1]), kpi);
                      const py = evaluateKpiOnRows(yg.get(yKeys[yKeys.length - 2]), kpi);
                      yoyCmp = evaluateComparison(kpi.title, cy, py, { isPercentage: isPctKpi });
                    }
                  }
                  const statusObj = (momCmp?.hasComparison || yoyCmp?.hasComparison)
                    ? getKPIStatus(
                        {
                          direction: (momCmp?.direction || yoyCmp?.direction) === 'lower_is_better' ? 'lower_is_better' : 'higher_is_better',
                          varianceUnit: isPctKpi ? 'pp' : '%',
                          decimals: 1,
                        },
                        yoyCmp?.hasComparison ? evaluateKpiOnRows(groupRowsBy(rows, 'CalendarYear').get(Array.from(groupRowsBy(rows, 'CalendarYear').keys()).sort().slice(-1)[0]), kpi) : hist[hist.length - 1],
                        yoyCmp?.hasComparison ? evaluateKpiOnRows(groupRowsBy(rows, 'CalendarYear').get(Array.from(groupRowsBy(rows, 'CalendarYear').keys()).sort().slice(-2)[0]), kpi) : hist[hist.length - 2],
                      )
                    : null;

                  const cmpParts = [];
                  if (momCmp?.hasComparison) cmpParts.push(`${momCmp.label} MoM`);
                  if (yoyCmp?.hasComparison) cmpParts.push(`${yoyCmp.label} YoY`);
                  const cmpText = cmpParts.length ? cmpParts.join(' · ') : `${kpi.source_model_id} • ${rows.length} rows`;

                  return (
                    <KPICard
                      key={kpi.component_id}
                      title={kpi.title}
                      value={fmt}
                      unit={kpi.subtitle || ''}
                      comparison={cmpText}
                      status={statusObj}
                      historicalValues={hist}
                      unavailable={val === null}
                      tooltip={`${kpi.selection_rationale || kpi.title}${cmpParts.length ? ` | ${cmpParts.join(' | ')}` : ''}`}
                    />
                  );
                })}
              </KPIGrid>
            )}

            {/* Dynamic LLM-Defined Executive Sections (Row 1: 2 charts, Row 2: 3 charts; supporting tables on demand) */}
            {(blueprint.sections || [])
              .filter((s) => showDetailTables || s.section_purpose !== 'supporting_detail')
              .map((section) => (
              <section key={section.section_id} style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: '4px 12px', padding: '0 2px' }}>
                  <h2 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 600, color: '#12345A' }}>{section.section_title}</h2>
                  {showRationale && (
                    <span style={{ fontSize: '0.67rem', color: '#64748B' }}>{section.layout_rationale}</span>
                  )}
                </div>
                <div className={`sac-custom-chart-grid spacing-${blueprint.spacing_intent || 'standard'}`}>
                  {section.components.map((comp) => (
                    <div
                      key={comp.component_id}
                      className={`sac-llm-grid-item emphasis-${comp.card_emphasis || 'standard'}`}
                      data-importance={comp.component_importance || 'standard'}
                      style={{
                        '--llm-col-d': comp.responsive_behavior?.desktop || comp.col_span,
                        '--llm-col-t': comp.responsive_behavior?.tablet || (comp.col_span >= 8 ? 2 : 1),
                        '--llm-col-m': comp.responsive_behavior?.mobile || 1,
                      }}
                    >
                      {renderComponent(comp)}
                    </div>
                  ))}
                </div>
              </section>
            ))}

            <DashboardFooter
              pageNum={1}
              totalPages={1}
              rowCount={filteredRows.length}
              llmRowsSent={blueprint.llm_isolation?.data_rows_sent_to_llm ?? 0}
              generationSource={blueprint.designed_by}
            />
          </div>
        </div>
      </div>

      {inspectedComp && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Chart design inspection for ${inspectedComp.title}`}
          onClick={() => setInspectedComp(null)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(11, 37, 69, 0.35)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            padding: '16px',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#FFFFFF',
              border: '1px solid #DCE6F1',
              borderRadius: '10px',
              width: '100%',
              maxWidth: '580px',
              boxShadow: '0 16px 40px rgba(11, 37, 69, 0.22)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                background: '#0B2545',
                color: '#FFFFFF',
                padding: '12px 16px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
              }}
            >
              <div>
                <div style={{ fontSize: '0.9rem', fontWeight: 600 }}>{inspectedComp.title}</div>
                <div style={{ fontSize: '0.7rem', color: '#BFDBFE' }}>
                  AI Chart Design Reasoning • SAC Widget: {inspectedComp.sac_widget_name || inspectedComp.chart_type || inspectedComp.component_type}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectedComp(null)}
                aria-label="Close chart inspection panel"
                style={{ background: 'transparent', border: 'none', color: '#FFFFFF', cursor: 'pointer', padding: '4px' }}
              >
                <X size={16} />
              </button>
            </div>
            <div style={{ padding: '14px 16px', display: 'grid', gridTemplateColumns: '1fr', gap: '8px', maxHeight: '70vh', overflowY: 'auto' }}>
              {[
                ['Analytical Question', inspectedComp.analytical_question],
                ['Business Purpose', inspectedComp.business_purpose || inspectedComp.analytical_purpose],
                ['Chart Selection Reason', inspectedComp.chart_selection_reason || inspectedComp.selection_rationale],
                ['Measure Semantics', inspectedComp.measure_semantics],
                ['Dimension Semantics', inspectedComp.dimension_semantics],
                ['Aggregation Reason', inspectedComp.aggregation_reason],
                ['Unit Compatibility', inspectedComp.unit_compatibility],
                ['Expected Insight', inspectedComp.expected_insight],
              ].map(([label, val]) => (
                <div
                  key={label}
                  style={{
                    background: '#F4F8FD',
                    border: '1px solid #DCE6F1',
                    borderRadius: '6px',
                    padding: '8px 10px',
                  }}
                >
                  <div style={{ fontSize: '0.67rem', fontWeight: 700, color: '#1769C2', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                    {label}
                  </div>
                  <div style={{ fontSize: '0.78rem', color: '#172B45', marginTop: '2px', lineHeight: 1.4 }}>
                    {val || 'Not provided.'}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default LLMBlueprintDashboard;
