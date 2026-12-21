import React from 'react';
import ReactECharts from 'echarts-for-react';
import { Loader2, AlertTriangle } from 'lucide-react';

// Safe arithmetic expression evaluator (supports +, -, *, /, parentheses, numbers, measure identifiers)
// Avoids eval() / Function().
const evaluateSafeFormula = (formula, valuesMap) => {
  if (!formula || typeof formula !== 'string') return null;
  const expr = formula.replace(/\bSUM\s*\(([^)]+)\)/gi, '$1').replace(/\bAVG\s*\(([^)]+)\)/gi, '$1');
  const tokens = expr.match(/([A-Za-z_][A-Za-z0-9_]*|\d+(\.\d+)?|[+\-*/()])/g);
  if (!tokens || tokens.length === 0) return null;

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const parseFactor = () => {
    const tok = peek();
    if (!tok) return 0;
    if (tok === '(') {
      consume();
      const val = parseExpr();
      if (peek() === ')') consume();
      return val;
    }
    if (tok === '-') {
      consume();
      return -parseFactor();
    }
    if (tok === '+') {
      consume();
      return parseFactor();
    }
    consume();
    if (/^\d+(\.\d+)?$/.test(tok)) return parseFloat(tok);
    if (tok in valuesMap) return Number(valuesMap[tok]) || 0;
    const matchKey = Object.keys(valuesMap).find((k) => k.toLowerCase() === tok.toLowerCase());
    if (matchKey) return Number(valuesMap[matchKey]) || 0;
    return 0;
  };

  const parseTerm = () => {
    let left = parseFactor();
    while (peek() === '*' || peek() === '/') {
      const op = consume();
      const right = parseFactor();
      if (op === '*') left *= right;
      else left = right === 0 ? 0 : left / right;
    }
    return left;
  };

  const parseExpr = () => {
    let left = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = consume();
      const right = parseTerm();
      if (op === '+') left += right;
      else left -= right;
    }
    return left;
  };

  try {
    const result = parseExpr();
    return Number.isFinite(result) ? result : null;
  } catch {
    return null;
  }
};

const aggregateValues = (rows, field, agg = 'SUM') => {
  if (!Array.isArray(rows) || rows.length === 0) return 0;
  const method = String(agg || 'SUM').toUpperCase();
  const nums = rows
    .map((r) => Number(r?.[field]))
    .filter((n) => Number.isFinite(n));

  if (method === 'COUNT') return rows.length;
  if (method === 'COUNT_DISTINCT') {
    const distinct = new Set(rows.map((r) => r?.[field]).filter((v) => v !== null && v !== undefined && v !== ''));
    // If simulated count field holds literal 1s per row, fall back to row count
    if (distinct.size === 1 && nums.length === rows.length && nums[0] === 1) {
      return rows.length;
    }
    return distinct.size;
  }
  if (nums.length === 0) return 0;
  if (method === 'AVG' || method === 'AVERAGE') return nums.reduce((a, b) => a + b, 0) / nums.length;
  if (method === 'MIN') return Math.min(...nums);
  if (method === 'MAX') return Math.max(...nums);
  if (method === 'FIRST') return nums[0];
  if (method === 'LAST') {
    const nonZero = nums.filter((n) => n !== 0);
    return nonZero.length > 0 ? nonZero[nonZero.length - 1] : nums[nums.length - 1];
  }
  return nums.reduce((a, b) => a + b, 0);
};

const formatMetricValue = (val, formatHint, unitText) => {
  const num = Number(val) || 0;
  if (formatHint === 'percent' || unitText === '%') {
    return { main: `${num.toFixed(1)}%`, suffix: '', unitLabel: 'percentage' };
  }
  if (formatHint === 'duration') {
    return { main: num.toFixed(1), suffix: unitText ? unitText.toLowerCase() : 'days', unitLabel: 'average duration' };
  }
  if (formatHint === 'currency') {
    const sym = unitText === 'EUR' ? '€' : unitText === 'GBP' ? '£' : '$';
    const abs = Math.abs(num);
    if (abs >= 1_000_000) return { main: `${sym}${(num / 1_000_000).toFixed(2)}`, suffix: 'M', unitLabel: `in ${unitText || 'USD'}` };
    if (abs >= 1_000) return { main: `${sym}${(num / 1_000).toFixed(1)}`, suffix: 'K', unitLabel: `in ${unitText || 'USD'}` };
    return { main: `${sym}${num.toFixed(2)}`, suffix: '', unitLabel: `in ${unitText || 'USD'}` };
  }
  if (formatHint === 'integer') {
    return { main: Math.round(num).toLocaleString(), suffix: unitText || '', unitLabel: unitText ? `in ${unitText}` : 'count' };
  }
  const abs = Math.abs(num);
  if (abs >= 1_000_000) return { main: `${(num / 1_000_000).toFixed(2)}`, suffix: 'M', unitLabel: unitText ? `in ${unitText}` : 'units' };
  return { main: Number.isInteger(num) ? num.toLocaleString() : num.toLocaleString(undefined, { maximumFractionDigits: 1 }), suffix: '', unitLabel: unitText ? `in ${unitText}` : 'units' };
};

const humanize = (name) => String(name || '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/_/g, ' ').trim();

const generateMockData = (dimensions, measures, type) => {
  if (dimensions.length === 0) dimensions = ['Category'];
  if (measures.length === 0) measures = ['Value'];

  const t = type.toLowerCase();
  const categories = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'];

  if (t === 'sankey') {
    const d1 = dimensions[0] || 'Source';
    const d2 = dimensions[1] || 'Target';
    return [
      { source: `${d1} A`, target: `${d2} 1`, value: 100 },
      { source: `${d1} A`, target: `${d2} 2`, value: 40 },
      { source: `${d1} B`, target: `${d2} 1`, value: 80 },
      { source: `${d1} B`, target: `${d2} 3`, value: 50 },
      { source: `${d2} 1`, target: 'Outcome X', value: 60 },
      { source: `${d2} 1`, target: 'Outcome Y', value: 40 },
    ];
  }
  if (t === 'heat_map') {
    const d1 = dimensions[0] || 'X';
    const d2 = dimensions[1] || 'Y';
    const xVals = [`${d1} 1`, `${d1} 2`, `${d1} 3`, `${d1} 4`, `${d1} 5`, `${d1} 6`];
    const yVals = [`${d2} A`, `${d2} B`, `${d2} C`, `${d2} D`, `${d2} E`, `${d2} F`, `${d2} G`];
    const data = [];
    for (let i = 0; i < xVals.length; i++) {
      for (let j = 0; j < yVals.length; j++) {
        data.push([i, j, Math.round(Math.random() * 10)]);
      }
    }
    return { data, x: xVals, y: yVals };
  }
  if (t === 'box_plot') {
    return [
      [850, 740, 900, 1070, 930, 850, 950, 980, 980, 880, 1000, 980],
      [960, 940, 960, 940, 880, 800, 850, 880, 900, 840, 830, 790],
      [890, 810, 810, 820, 800, 770, 760, 740, 750, 760, 910, 920],
      [890, 840, 780, 810, 760, 810, 790, 810, 820, 850, 870, 870],
    ];
  }
  if (t === 'tree_map' || t === 'marimekko') {
    const d1 = dimensions[0] || 'Category';
    const d2 = dimensions[1] || d1;
    return [
      { name: `${d1} A`, value: 40, children: [{ name: `${d2} X`, value: 20 }, { name: `${d2} Y`, value: 20 }] },
      { name: `${d1} B`, value: 30, children: [{ name: `${d2} X`, value: 15 }, { name: `${d2} Y`, value: 15 }] },
      { name: `${d1} C`, value: 20 },
    ];
  }
  if (t === 'waterfall') {
    const d1 = dimensions[0] || 'Step';
    return [
      { name: 'Start', value: 900 },
      { name: `${d1} 1`, value: 345 },
      { name: `${d1} 2`, value: -393 },
      { name: `${d1} 3`, value: 108 },
      { name: `${d1} 4`, value: -154 },
      { name: `${d1} 5`, value: 135 },
      { name: 'End', value: 941 },
    ];
  }

  const mockPool = {
    CUSTOMER: ['Domestic US Customer 1', 'Domestic Customer US 3', 'Global Partner A', 'Enterprise Corp', 'SMB LLC', 'Retail Direct'],
    PRODUCT: ['TG11', 'TG12', 'TG13', 'TG14', 'TG15', 'TG16'],
    SALESORDER: ['0000000011', '0000000009', '0000000010', '0000000068', '0200000000', '0000000012'],
    SALESORDERITEM: ['000010', '000020', '000030', '000040', '000050', '000060'],
  };

  const data = [];
  categories.forEach((cat, idx) => {
    const row = {};
    dimensions.forEach((d, dIdx) => {
      if (!d || typeof d !== 'string') return;
      const dUpper = d.toUpperCase();
      if (dIdx === 0 && !mockPool[dUpper]) {
        row[d] = `${dUpper} ${idx + 1}`;
      } else if (mockPool[dUpper]) {
        row[d] = mockPool[dUpper][idx % mockPool[dUpper].length];
      } else {
        row[d] = `Cat-${idx + 1}`;
      }
    });

    measures.forEach((m, mIdx) => {
      if (!m || typeof m !== 'string') return;
      if (t === 'pareto' && mIdx === 1) {
        row[m] = Math.round(Math.random() * 100);
      } else {
        row[m] = Math.round(Math.random() * 1000) + 100;
      }
    });
    data.push(row);
  });
  return data;
};

const WidgetRenderer = ({ widget, mockDataset, skipSimulatedDelay = false }) => {
  const { type, bindings, kpiMeta, fieldLabels, measureAggregations, measureFormats } = widget;
  const t = (type || 'bar_column').toLowerCase();

  const dims = React.useMemo(() => bindings?.dimensions || [], [bindings?.dimensions]);
  const meas = React.useMemo(() => bindings?.measures || [], [bindings?.measures]);

  // Honor enterprise design guidelines palette when supplied
  const colors = React.useMemo(() => {
    if (Array.isArray(widget.style?.colorPalette) && widget.style.colorPalette.length > 0) {
      return widget.style.colorPalette;
    }
    return ['#0C447C', '#0F6E56', '#854F0B', '#712B13', '#3C3489', '#185FA5'];
  }, [widget.style?.colorPalette]);

  const [loading, setLoading] = React.useState(() => !window.isExporting && !skipSimulatedDelay);

  React.useEffect(() => {
    if (window.isExporting || skipSimulatedDelay) {
      return;
    }

    const startTimer = setTimeout(() => setLoading(true), 0);
    const timer = setTimeout(() => {
      setLoading(false);
    }, 900 + Math.random() * 600);
    return () => {
      clearTimeout(startTimer);
      clearTimeout(timer);
    };
  }, [dims, meas, t, skipSimulatedDelay]);

  const mockData = React.useMemo(() => {
    let baseMock = mockDataset;
    if (mockDataset && !Array.isArray(mockDataset)) {
      const sourceModel = widget.dataSource?.modelId || widget.source_model;
      if (sourceModel && mockDataset[sourceModel]) {
        baseMock = mockDataset[sourceModel];
      } else {
        baseMock = Object.values(mockDataset)[0];
      }
    }
    return baseMock || generateMockData(dims, meas, t);
  }, [dims, meas, t, mockDataset, widget.dataSource?.modelId, widget.source_model]);

  const getLabel = (field) => (fieldLabels && fieldLabels[field]) || humanize(field);
  const getAgg = (field) => (measureAggregations && measureAggregations[field]) || (kpiMeta?.aggregation) || 'SUM';

  if (loading && !skipSimulatedDelay) {
    return (
      <div style={{ display: 'flex', height: '100%', alignItems: 'center', justifyContent: 'center' }}>
        <Loader2 className="spin" size={24} color={colors[0]} />
      </div>
    );
  }

  // Empty filter state
  if (Array.isArray(mockData) && mockData.length === 0) {
    return (
      <div style={{ display: 'flex', height: '100%', alignItems: 'center', justifyContent: 'center', color: '#94a3b8', fontSize: '0.85rem' }}>
        No simulated records match the active filters.
      </div>
    );
  }

  // 1. TABLE
  if (t === 'table') {
    return (
      <div style={{ height: '100%', overflow: 'auto', paddingRight: '8px' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.82rem', whiteSpace: 'nowrap' }}>
          <thead style={{ position: 'sticky', top: 0, backgroundColor: '#f8fafc', zIndex: 1 }}>
            <tr>
              {dims.map((d) => (
                <th key={d} style={{ padding: '10px 12px', borderBottom: '2px solid #cbd5e1', color: '#334155', fontWeight: 600 }}>
                  {getLabel(d)}
                </th>
              ))}
              {meas.map((m) => (
                <th key={m} style={{ padding: '10px 12px', borderBottom: '2px solid #cbd5e1', color: '#0C447C', fontWeight: 600, textAlign: 'right' }}>
                  {getLabel(m)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {mockData.map((row, i) => (
              <tr
                key={i}
                style={{ transition: 'background-color 0.15s' }}
                onMouseOver={(e) => { e.currentTarget.style.backgroundColor = '#f1f5f9'; }}
                onMouseOut={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
              >
                {dims.map((d) => (
                  <td key={d} style={{ padding: '8px 12px', borderBottom: '1px solid #f1f5f9', color: '#334155' }}>
                    {row[d] ?? '-'}
                  </td>
                ))}
                {meas.map((m) => (
                  <td key={m} style={{ padding: '8px 12px', borderBottom: '1px solid #f1f5f9', color: '#0f172a', fontWeight: 500, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                    {row[m] != null ? Number(row[m]).toLocaleString(undefined, { maximumFractionDigits: 2 }) : '-'}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  // 2. NUMERIC POINT (KPI CARD)
  if (t === 'numeric_point' || t === 'kpi_card') {
    const primaryMeasure = meas[0] || kpiMeta?.sourceMeasures?.[0] || 'KPI';
    let value = 0;

    if (kpiMeta?.isDerived && kpiMeta?.formula && Array.isArray(mockData) && mockData.length > 0) {
      const totalsMap = {};
      (kpiMeta.sourceMeasures || meas).forEach((sm) => {
        totalsMap[sm] = aggregateValues(mockData, sm, 'SUM');
      });
      const computed = evaluateSafeFormula(kpiMeta.formula, totalsMap);
      value = computed !== null ? computed : aggregateValues(mockData, primaryMeasure, getAgg(primaryMeasure));
    } else if (Array.isArray(mockData) && mockData.length > 0) {
      value = aggregateValues(mockData, primaryMeasure, getAgg(primaryMeasure));
    }

    const currencyFromRow = kpiMeta?.currencyField && Array.isArray(mockData) && mockData[0]
      ? mockData[0][kpiMeta.currencyField]
      : null;
    const unitFromRow = kpiMeta?.unitField && Array.isArray(mockData) && mockData[0]
      ? mockData[0][kpiMeta.unitField]
      : null;
    const effectiveUnit = kpiMeta?.unit || currencyFromRow || unitFromRow || null;

    const formatHint = kpiMeta?.formatHint || (
      /(AMOUNT|REVENUE|PRICE|COST|SALES|PROFIT|TAX|VALUE)/i.test(primaryMeasure) ? 'currency'
        : /(PCT|RATE|RATIO|MARGIN)/i.test(primaryMeasure) ? 'percent'
          : 'number'
    );

    const formatted = formatMetricValue(value, formatHint, effectiveUnit);
    const aggLabel = (kpiMeta?.aggregation || getAgg(primaryMeasure) || 'SUM').toUpperCase();
    const additivity = kpiMeta?.additivity || '';

    return (
      <div style={{
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        height: '100%',
        backgroundColor: '#ffffff',
        borderRadius: '6px',
        border: '1px solid #e2e8f0',
        borderLeft: `4px solid ${colors[0]}`,
        padding: '12px 16px',
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
          <span style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 500 }}>
            {formatted.unitLabel}
          </span>
          <span style={{
            fontSize: '0.65rem',
            fontWeight: 700,
            padding: '2px 6px',
            borderRadius: '999px',
            textTransform: 'uppercase',
            backgroundColor: additivity === 'non_additive' ? '#fef3c7' : additivity === 'semi_additive' ? '#e0f2fe' : '#dcfce7',
            color: additivity === 'non_additive' ? '#92400e' : additivity === 'semi_additive' ? '#075985' : '#166534',
          }}>
            {aggLabel}
          </span>
        </div>

        <div style={{ fontSize: '1.65rem', fontWeight: 700, color: '#0f172a', display: 'flex', alignItems: 'baseline', fontVariantNumeric: 'tabular-nums', margin: '4px 0' }}>
          <span>{formatted.main}</span>
          {formatted.suffix && (
            <span style={{ fontSize: '0.9rem', fontWeight: 600, color: '#64748b', marginLeft: '4px' }}>
              {formatted.suffix}
            </span>
          )}
        </div>

        <div style={{ fontSize: '0.7rem', color: '#64748b', display: 'flex', alignItems: 'center', gap: '4px', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>
          {kpiMeta?.isDerived && kpiMeta?.formula ? (
            <span title={kpiMeta.formula} style={{ fontFamily: 'monospace', color: '#0C447C' }}>
              ƒ: {kpiMeta.formula}
            </span>
          ) : kpiMeta?.additivityWarning ? (
            <span title={kpiMeta.additivityWarning} style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', color: '#92400e' }}>
              <AlertTriangle size={11} /> {additivity.replace(/_/g, ' ') || 'check'}
            </span>
          ) : (
            <span>Simulated • {mockData.length} row(s)</span>
          )}
        </div>
      </div>
    );
  }

  // --- ECHARTS CONFIGURATION FACTORY ---
  const option = {
    animation: !window.isExporting,
    color: colors,
    tooltip: {
      trigger: 'axis',
      backgroundColor: 'rgba(15, 23, 42, 0.92)',
      borderColor: '#334155',
      textStyle: { color: '#f8fafc', fontSize: 12 },
    },
    legend: { bottom: 0, type: 'scroll', textStyle: { color: '#475569', fontSize: 11 } },
    grid: { left: '4%', right: '5%', top: '12%', bottom: '18%', containLabel: true },
  };

  let chartData = [];
  if (Array.isArray(mockData) && dims.length > 0) {
    const groups = {};
    mockData.forEach((curr) => {
      const key = String(curr[dims[0]] ?? 'Unknown');
      if (!groups[key]) groups[key] = [];
      groups[key].push(curr);
    });
    const keys = Object.keys(groups);
    // Keep natural chronological order when category looks like YYYY-MM, YYYY-Q#, or ISO date
    if (keys.length > 1 && keys.every((k) => /^\d{4}-(?:Q\d|\d{2}(?:-\d{2})?)$/.test(k))) {
      keys.sort();
    }
    chartData = keys.map((key) => {
      const bucket = groups[key];
      const aggregated = { [dims[0]]: key };
      meas.forEach((m) => {
        const val = aggregateValues(bucket, m, getAgg(m));
        aggregated[m] = Number(val.toFixed(2));
      });
      return aggregated;
    });
  } else if (Array.isArray(mockData)) {
    chartData = mockData;
  }

  const xData = (chartData.length > 0 && dims[0] && dims[0] in chartData[0])
    ? chartData.map((d) => d[dims[0]])
    : [];

  // Sort bar charts descending when category is non-temporal
  const isTemporalX = xData.length > 1 && xData.every((k) => /^\d{4}-(?:Q\d|\d{2}(?:-\d{2})?)$/.test(String(k)));
  if (!isTemporalX && (t === 'bar_column' || t === 'donut' || t === 'pie') && meas[0] && chartData.length > 1) {
    chartData.sort((a, b) => (Number(b[meas[0]]) || 0) - (Number(a[meas[0]]) || 0));
  }
  const sortedXData = (chartData.length > 0 && dims[0] && dims[0] in chartData[0])
    ? chartData.map((d) => d[dims[0]])
    : xData;

  const axisStyle = {
    axisLine: { lineStyle: { color: '#cbd5e1' } },
    axisLabel: { color: '#475569', fontSize: 11 },
    splitLine: { lineStyle: { color: '#f1f5f9', type: 'dashed' } },
  };

  switch (t) {
    case 'bar_column':
    case 'histogram':
      option.xAxis = {
        type: 'category',
        data: sortedXData,
        ...axisStyle,
        axisLabel: {
          ...axisStyle.axisLabel,
          interval: 0,
          rotate: sortedXData.length > 5 ? 18 : 0,
          formatter: (val) => (String(val).length > 14 ? `${String(val).slice(0, 14)}…` : val),
        },
      };
      option.yAxis = { type: 'value', ...axisStyle };
      option.series = meas.map((m, idx) => ({
        name: getLabel(m),
        type: 'bar',
        barMaxWidth: 48,
        barCategoryGap: t === 'histogram' ? '0%' : '26%',
        itemStyle: { borderRadius: [4, 4, 0, 0], color: colors[idx % colors.length] },
        data: chartData.map((d) => d[m]),
      }));
      break;

    case 'stacked_bar_column':
      option.xAxis = { type: 'category', data: sortedXData, ...axisStyle };
      option.yAxis = { type: 'value', ...axisStyle };
      option.series = meas.map((m, idx) => ({
        name: getLabel(m),
        type: 'bar',
        stack: 'total',
        barMaxWidth: 48,
        itemStyle: { color: colors[idx % colors.length] },
        data: chartData.map((d) => d[m]),
      }));
      break;

    case 'line':
    case 'time_series':
      option.xAxis = { type: 'category', data: xData, boundaryGap: false, ...axisStyle };
      option.yAxis = { type: 'value', ...axisStyle };
      option.series = meas.map((m, idx) => ({
        name: getLabel(m),
        type: 'line',
        smooth: true,
        symbolSize: 7,
        lineStyle: { width: 3, color: colors[idx % colors.length] },
        itemStyle: { color: colors[idx % colors.length] },
        areaStyle: meas.length === 1 ? { opacity: 0.08, color: colors[idx % colors.length] } : undefined,
        data: chartData.map((d) => d[m]),
      }));
      break;

    case 'area':
    case 'stacked_area':
      option.xAxis = { type: 'category', data: xData, boundaryGap: false, ...axisStyle };
      option.yAxis = { type: 'value', ...axisStyle };
      option.series = meas.map((m, idx) => ({
        name: getLabel(m),
        type: 'line',
        smooth: true,
        stack: t === 'stacked_area' ? 'total' : undefined,
        lineStyle: { width: 2.5, color: colors[idx % colors.length] },
        itemStyle: { color: colors[idx % colors.length] },
        areaStyle: { opacity: 0.25, color: colors[idx % colors.length] },
        data: chartData.map((d) => d[m]),
      }));
      break;

    case 'combination_column_line':
    case 'combination_stacked_column_line':
    case 'pareto':
      option.xAxis = { type: 'category', data: xData, ...axisStyle };
      option.yAxis = [
        { type: 'value', name: getLabel(meas[0]), ...axisStyle, nameTextStyle: { color: '#64748b', fontSize: 10 } },
        { type: 'value', name: getLabel(meas[1] || 'Series 2'), alignTicks: true, ...axisStyle, nameTextStyle: { color: '#64748b', fontSize: 10 } },
      ];
      option.series = meas.map((m, idx) => ({
        name: getLabel(m),
        type: idx === 0 ? 'bar' : 'line',
        yAxisIndex: idx === 0 ? 0 : 1,
        smooth: idx !== 0,
        barMaxWidth: 42,
        itemStyle: { color: colors[idx % colors.length], borderRadius: idx === 0 ? [4, 4, 0, 0] : 0 },
        lineStyle: idx !== 0 ? { width: 3, color: colors[idx % colors.length] } : undefined,
        stack: t.includes('stacked') && idx === 0 ? 'total' : undefined,
        data: chartData.map((d) => d[m]),
      }));
      break;

    case 'pie':
    case 'donut': {
      const pieItems = chartData.map((d) => ({ name: d[dims[0]], value: d[meas[0]] }));
      const pieTotal = pieItems.reduce((acc, it) => acc + (Number(it.value) || 0), 0);
      const pieTotalText = pieTotal >= 1_000_000
        ? `${(pieTotal / 1_000_000).toFixed(2)} M`
        : pieTotal >= 1_000
          ? `${(pieTotal / 1_000).toFixed(1)} K`
          : pieTotal.toFixed(0);
      option.tooltip = { trigger: 'item', formatter: '{b}: {c} ({d}%)' };
      option.xAxis = { show: false };
      option.yAxis = { show: false };
      option.legend = { show: true, bottom: 0, type: 'scroll', textStyle: { color: '#475569', fontSize: 11 } };
      option.series = [
        {
          name: getLabel(meas[0]),
          type: 'pie',
          radius: t === 'donut' ? ['50%', '72%'] : '64%',
          center: ['50%', '44%'],
          itemStyle: { borderColor: '#ffffff', borderWidth: 2 },
          label: {
            show: true,
            color: '#334155',
            fontSize: 11,
            formatter: (params) => {
              const name = params.name || '';
              const short = name.length > 14 ? `${name.substring(0, 14)}…` : name;
              return `${short}: ${params.percent}%`;
            },
          },
          data: pieItems,
        },
        ...(t === 'donut'
          ? [{
              type: 'pie',
              silent: true,
              radius: ['0%', '50%'],
              center: ['50%', '44%'],
              animation: false,
              tooltip: { show: false },
              emphasis: { disabled: true },
              itemStyle: { color: 'transparent', borderWidth: 0 },
              labelLine: { show: false },
              label: {
                show: true,
                position: 'center',
                align: 'center',
                verticalAlign: 'middle',
                formatter: `{val|${pieTotalText}}\n{sub|Total}`,
                rich: {
                  val: { fontSize: 13.5, fontWeight: 700, color: '#163A5F', lineHeight: 17, align: 'center' },
                  sub: { fontSize: 9.5, fontWeight: 500, color: '#657C93', lineHeight: 13, align: 'center' },
                },
              },
              data: [{ value: 1, name: '' }],
            }]
          : []),
      ];
      break;
    }

    case 'gauge': {
      const val = Array.isArray(mockData) && meas[0] ? Math.min(100, Math.round(aggregateValues(mockData, meas[0], getAgg(meas[0])))) : 75;
      option.tooltip = { formatter: '{a} <br/>{b} : {c}%' };
      option.series = [{
        name: getLabel(meas[0] || 'KPI'),
        type: 'gauge',
        center: ['50%', '60%'],
        radius: '85%',
        progress: { show: true, width: 12 },
        axisLine: { lineStyle: { width: 12 } },
        axisTick: { show: false },
        splitLine: { length: 12, lineStyle: { width: 2, color: '#999' } },
        axisLabel: { distance: 15, fontSize: 10, color: '#666' },
        detail: { valueAnimation: true, formatter: '{value}%', fontSize: 26, offsetCenter: [0, '50%'] },
        title: { offsetCenter: [0, '80%'], fontSize: 12 },
        data: [{ value: val, name: getLabel(dims[0] || 'Score') }],
      }];
      break;
    }

    case 'bullet':
      option.xAxis = { type: 'value', max: 100 };
      option.yAxis = { type: 'category', data: [getLabel(meas[0] || 'KPI')] };
      option.series = [
        { name: 'Background', type: 'bar', itemStyle: { color: '#e2e8f0' }, barWidth: '40%', data: [100], animation: false },
        { name: getLabel(meas[0] || 'Actual'), type: 'bar', barWidth: '20%', data: [75], z: 3 },
        { name: getLabel(meas[1] || 'Target'), type: 'scatter', symbol: 'rect', symbolSize: [5, 40], itemStyle: { color: '#0f172a' }, data: [85], z: 4 },
      ];
      break;

    case 'sankey': {
      let links;
      if (Array.isArray(mockData) && mockData.length > 0 && ('source' in mockData[0])) {
        links = mockData;
      } else {
        const d1 = dims[0] || 'Source';
        const d2 = dims[1] || dims[0] || 'Target';
        const m = meas[0] || 'Value';
        links = (Array.isArray(mockData) ? mockData : []).map((d) => ({ source: String(d[d1] || 'Unknown'), target: String(d[d2] || 'Unknown'), value: d[m] || 0 }));
      }
      option.tooltip = { trigger: 'item', triggerOn: 'mousemove' };
      option.series = [{
        type: 'sankey',
        data: Array.from(new Set(links.flatMap((d) => [d.source, d.target]))).map((name) => ({ name })),
        links,
        emphasis: { focus: 'adjacency' },
        lineStyle: { color: 'gradient', curveness: 0.5 },
      }];
      break;
    }

    case 'radar':
      option.tooltip = { trigger: 'item' };
      option.radar = { indicator: xData.map((d) => ({ name: d, max: Math.max(...chartData.map((r) => Number(r[meas[0]]) || 0), 100) })) };
      option.series = [{
        type: 'radar',
        data: meas.map((m) => ({
          name: getLabel(m),
          value: chartData.map((d) => d[m]),
        })),
      }];
      break;

    case 'scatter':
    case 'scatterplot':
    case 'bubble':
    case 'cluster_bubble':
      option.tooltip = { trigger: 'item' };
      option.grid = { left: '8%', right: '8%', top: '15%', bottom: '15%', containLabel: true };
      option.xAxis = { type: 'value', name: getLabel(meas[0]), scale: true, ...axisStyle };
      option.yAxis = { type: 'value', name: getLabel(meas[1] || meas[0]), scale: true, ...axisStyle };
      option.series = [{
        type: 'scatter',
        clip: false,
        itemStyle: { opacity: 0.78, color: colors[0] },
        symbolSize: t.includes('bubble') ? (data) => Math.max(10, Math.min(48, Math.abs(data[1] || 0) / 1000)) : 12,
        data: (Array.isArray(mockData) ? mockData : []).map((d) => [d[meas[0]], d[meas[1] || meas[0]], dims[0] ? d[dims[0]] : '']),
      }];
      break;

    case 'funnel':
      option.tooltip = { trigger: 'item', formatter: '{a} <br/>{b} : {c}' };
      option.series = [{
        name: getLabel(meas[0] || 'Funnel'),
        type: 'funnel',
        left: '10%',
        top: 30,
        bottom: 40,
        width: '80%',
        sort: 'descending',
        gap: 2,
        label: { show: true, position: 'inside' },
        data: chartData.map((d) => ({ name: d[dims[0]], value: d[meas[0]] })),
      }];
      break;

    case 'tree_map':
    case 'marimekko': {
      option.tooltip = { formatter: '{b}: {c}' };
      let treeData = mockData;
      if (Array.isArray(mockData) && mockData.length > 0 && !('children' in mockData[0]) && !('value' in mockData[0])) {
        treeData = chartData.map((d) => ({ name: String(d[dims[0]]), value: d[meas[0]] }));
      }
      option.series = [{
        type: 'treemap',
        data: treeData,
        roam: false,
        nodeClick: false,
        breadcrumb: { show: false },
      }];
      break;
    }

    case 'heat_map': {
      let hmData; let xVals; let yVals; let maxVal;
      if (Array.isArray(mockData) && mockData.length > 0 && !mockData.data) {
        const d1 = dims[0] || 'X';
        const d2 = dims[1] || dims[0] || 'Y';
        const m = meas[0] || 'Value';
        xVals = Array.from(new Set(mockData.map((d) => String(d[d1] ?? 'N/A'))));
        yVals = Array.from(new Set(mockData.map((d) => String(d[d2] ?? 'N/A'))));
        const aggMethod = getAgg(m);
        const buckets = {};
        mockData.forEach((d) => {
          const xIdx = xVals.indexOf(String(d[d1] ?? 'N/A'));
          const yIdx = yVals.indexOf(String(d[d2] ?? 'N/A'));
          const key = `${xIdx}-${yIdx}`;
          if (!buckets[key]) buckets[key] = { xIdx, yIdx, rows: [] };
          buckets[key].rows.push(d);
        });
        hmData = Object.values(buckets).map((b) => [b.xIdx, b.yIdx, Number(aggregateValues(b.rows, m, aggMethod).toFixed(1))]);
        maxVal = Math.max(...hmData.map((d) => d[2]), 10);
      } else {
        hmData = mockData.data || [];
        xVals = mockData.x || [];
        yVals = mockData.y || [];
        maxVal = 10;
      }
      option.tooltip = { position: 'top' };
      option.grid = { left: '20%', right: '6%', height: '62%', top: '8%' };
      option.xAxis = { type: 'category', data: xVals, splitArea: { show: true }, axisLabel: { color: '#475569', fontSize: 10, rotate: xVals.length > 4 ? 16 : 0 } };
      option.yAxis = { type: 'category', data: yVals, splitArea: { show: true }, axisLabel: { color: '#475569', fontSize: 10 } };
      option.visualMap = {
        min: 0,
        max: maxVal,
        calculable: true,
        orient: 'horizontal',
        left: 'center',
        bottom: '2%',
        itemWidth: 12,
        itemHeight: 140,
        inRange: { color: ['#E6F1FB', '#B5D4F4', '#378ADD', '#0C447C'] },
      };
      option.series = [{
        name: getLabel(meas[0] || 'Value'),
        type: 'heatmap',
        data: hmData,
        label: {
          show: true,
          fontSize: 10,
          formatter: (params) => {
            const val = params.value[2];
            if (measureFormats?.[meas[0]] === 'currency' || val >= 1000) return `${(val / 1000).toFixed(1)}k`;
            return val;
          },
        },
        emphasis: { itemStyle: { shadowBlur: 8, shadowColor: 'rgba(0, 0, 0, 0.35)' } },
      }];
      break;
    }

    case 'box_plot':
      option.tooltip = { trigger: 'item', axisPointer: { type: 'shadow' } };
      option.xAxis = { type: 'category', boundaryGap: true, nameGap: 30, splitArea: { show: false }, data: [`${dims[0] || 'Cat'} 1`, `${dims[0] || 'Cat'} 2`, `${dims[0] || 'Cat'} 3`, `${dims[0] || 'Cat'} 4`] };
      option.yAxis = { type: 'value', splitArea: { show: true } };
      option.series = [{
        name: getLabel(meas[0] || 'Value'),
        type: 'boxplot',
        data: [
          [740, 850, 930, 980, 1070],
          [790, 830, 880, 940, 960],
          [740, 760, 800, 820, 920],
          [760, 810, 820, 850, 890],
        ],
      }];
      break;

    case 'waterfall': {
      let wfNames; let wfValues;
      if (Array.isArray(mockData) && mockData.length > 0 && !('value' in mockData[0])) {
        wfNames = chartData.map((d) => String(d[dims[0]]));
        wfValues = chartData.map((d) => d[meas[0]] || 0);
      } else {
        wfNames = (Array.isArray(mockData) ? mockData : []).map((d) => String(d.name || d[dims[0]]));
        wfValues = (Array.isArray(mockData) ? mockData : []).map((d) => (d.value !== undefined ? d.value : d[meas[0]]));
      }
      const bases = [0];
      let current = 0;
      for (let i = 0; i < wfValues.length - 1; i++) {
        current += wfValues[i];
        bases.push(current > 0 ? current : 0);
      }
      option.tooltip = { trigger: 'axis', axisPointer: { type: 'shadow' } };
      option.xAxis = { type: 'category', splitLine: { show: false }, data: wfNames };
      option.yAxis = { type: 'value' };
      option.series = [
        {
          name: 'Base',
          type: 'bar',
          stack: 'Total',
          itemStyle: { borderColor: 'transparent', color: 'transparent' },
          emphasis: { itemStyle: { borderColor: 'transparent', color: 'transparent' } },
          data: bases,
        },
        {
          name: getLabel(meas[0] || 'Value'),
          type: 'bar',
          stack: 'Total',
          label: { show: true, position: 'inside' },
          data: wfValues.map((v) => Math.abs(v)),
        },
      ];
      break;
    }

    default:
      option.xAxis = { type: 'category', data: xData, ...axisStyle };
      option.yAxis = { type: 'value', ...axisStyle };
      option.series = meas.map((m, idx) => ({
        name: getLabel(m),
        type: 'bar',
        itemStyle: { color: colors[idx % colors.length] },
        data: chartData.map((d) => d[m]),
      }));
  }

  return <ReactECharts option={option} notMerge={true} style={{ height: '100%', width: '100%' }} opts={{ renderer: 'svg' }} />;
};

export default WidgetRenderer;
