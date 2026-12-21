import { SAC_THEME, fmtCompactCurrency } from '../../utils/sacDashboardMapper';

const FONT_FAMILY = "'Inter', 'IBM Plex Sans', system-ui, -apple-system, sans-serif";

const BASE_AXIS = {
  axisLine: { lineStyle: { color: '#C8D8E8', width: 1 } },
  axisTick: { show: false },
  axisLabel: { color: '#64748B', fontSize: 11, fontFamily: FONT_FAMILY },
  splitLine: { lineStyle: { color: '#E8F0F8', type: 'dashed' } },
};

const BASE_TOOLTIP = {
  trigger: 'axis',
  confine: true,
  backgroundColor: '#FFFFFF',
  borderColor: '#DCE6F1',
  borderWidth: 1,
  padding: [9, 12],
  textStyle: { color: '#172B45', fontSize: 11.5, fontFamily: FONT_FAMILY },
  extraCssText: 'border-left: 3px solid #1769C2; box-shadow: 0 8px 24px rgba(11,37,69,0.16); border-radius: 4px;',
};

const _MONTH_SHORT_FMT = new Intl.DateTimeFormat('en-US', { month: 'short' });

/**
 * Formats monthly time-dimension axis labels to locale-aware 3-letter abbreviations
 * (`01` -> `Jan`, `2025-01` -> `Jan 2025`) while NEVER altering non-time categorical labels.
 * Underlying raw values should be preserved for chronological sorting and Linked Analysis.
 */
export const formatMonthAxisLabel = (raw, dimName = '') => {
  if (raw === null || raw === undefined) return '';
  const s = String(raw).trim();
  const dLow = String(dimName || '').toLowerCase();
  const isMonthDim = dLow.includes('month') || dLow.includes('period');

  // Multi-year YYYY-MM format (e.g., "2025-01", "2026-12")
  const ymMatch = /^(\d{4})-(0?[1-9]|1[0-2])$/.exec(s);
  if (ymMatch) {
    const dt = new Date(Number(ymMatch[1]), Number(ymMatch[2]) - 1, 1);
    return `${_MONTH_SHORT_FMT.format(dt)} ${ymMatch[1]}`;
  }

  // Standalone numeric month ("1".."12" or "01".."12") ONLY when dimension represents a month
  if (isMonthDim && /^(0?[1-9]|1[0-2])$/.test(s)) {
    const dt = new Date(2026, Number(s) - 1, 1);
    return _MONTH_SHORT_FMT.format(dt);
  }

  // ISO date string when dimension represents a month/date
  if ((isMonthDim || dLow.includes('date')) && /^\d{4}-(0[1-9]|1[0-2])-\d{2}/.test(s)) {
    const [y, m] = s.split('-');
    const dt = new Date(Number(y), Number(m) - 1, 1);
    return `${_MONTH_SHORT_FMT.format(dt)} ${y}`;
  }

  return s;
};

export const buildColumnOption = (
  categories,
  seriesList,
  { currency = 'USD', isPercent = false, showLabels = false, showAvgLine = false, activeCategory = null } = {}
) => {
  const firstData = seriesList[0]?.data || [];
  const avgVal =
    showAvgLine && firstData.length >= 2
      ? firstData.reduce((a, b) => a + (Number(b) || 0), 0) / firstData.length
      : null;

  const showLegend = seriesList.length > 1 || avgVal !== null;
  const legendData = seriesList.map((s) => s.name);
  if (avgVal !== null) legendData.push('Monthly Avg');

  const builtSeries = seriesList.map((s, idx) => ({
    name: s.name,
    type: 'bar',
    barMaxWidth: 34,
    cursor: 'pointer',
    emphasis: { itemStyle: { shadowBlur: 6, shadowColor: 'rgba(0,112,192,0.28)' } },
    itemStyle: {
      borderRadius: [2, 2, 0, 0],
      color: s.color || SAC_THEME.series[idx % SAC_THEME.series.length],
    },
    label: showLabels
      ? {
          show: true,
          position: 'top',
          fontSize: 9.5,
          fontWeight: 600,
          color: '#17365D',
          fontFamily: FONT_FAMILY,
          formatter: (p) => (isPercent ? `${Number(p.value).toFixed(1)}%` : fmtCompactCurrency(p.value, currency)),
        }
      : undefined,
    markLine: idx === 0 && avgVal !== null
      ? {
          symbol: ['none', 'none'],
          silent: true,
          lineStyle: { color: SAC_THEME.targetLine, type: 'dashed', width: 1.5 },
          label: {
            position: 'insideEndTop',
            distance: [0, 4],
            fontSize: 9.5,
            fontWeight: 600,
            color: '#17365D',
            backgroundColor: 'rgba(255,255,255,0.94)',
            padding: [1, 4],
            borderRadius: 2,
            formatter: `Avg ${isPercent ? `${avgVal.toFixed(1)}%` : fmtCompactCurrency(avgVal, currency)}`,
          },
          data: [{ yAxis: avgVal }],
        }
      : undefined,
    data: s.data.map((val, dIdx) => {
      const isDimmed = activeCategory && categories[dIdx] !== activeCategory;
      if (!isDimmed) return val;
      return { value: val, itemStyle: { opacity: 0.3 } };
    }),
  }));

  if (avgVal !== null) {
    builtSeries.push({
      name: 'Monthly Avg',
      type: 'line',
      data: [],
      symbol: 'none',
      lineStyle: { color: SAC_THEME.targetLine, type: 'dashed', width: 2 },
      itemStyle: { color: SAC_THEME.targetLine },
    });
  }

  return {
    color: SAC_THEME.series,
    tooltip: {
      ...BASE_TOOLTIP,
      axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(0,112,192,0.06)' } },
      valueFormatter: (v) => (isPercent ? `${Number(v).toFixed(1)}%` : fmtCompactCurrency(v, currency, true)),
    },
    legend: showLegend
      ? {
          show: true,
          top: 0,
          left: 'center',
          itemWidth: 12,
          itemHeight: 8,
          itemGap: 14,
          data: legendData,
          textStyle: { fontSize: 10, color: '#243447', fontFamily: FONT_FAMILY },
        }
      : undefined,
    grid: { left: 48, right: avgVal !== null ? 54 : 14, top: showLegend ? 30 : 18, bottom: 26 },
    xAxis: { type: 'category', data: categories, ...BASE_AXIS, splitLine: { show: false } },
    yAxis: {
      type: 'value',
      ...BASE_AXIS,
      axisLabel: {
        ...BASE_AXIS.axisLabel,
        formatter: (v) => (isPercent ? `${v}%` : v >= 1000 ? `${(v / 1000).toFixed(0)}K` : v),
      },
    },
    series: builtSeries,
  };
};

export const buildLineOption = (categories, seriesList, { currency = 'USD', isPercent = false } = {}) => ({
  color: SAC_THEME.series,
  tooltip: {
    ...BASE_TOOLTIP,
    valueFormatter: (v) => (isPercent ? `${Number(v).toFixed(1)}%` : fmtCompactCurrency(v, currency, true)),
  },
  legend: seriesList.length > 1
    ? { top: 0, right: 6, itemWidth: 12, itemHeight: 3, textStyle: { fontSize: 10, color: '#475569', fontFamily: FONT_FAMILY } }
    : undefined,
  grid: { left: 50, right: 16, top: seriesList.length > 1 ? 26 : 16, bottom: 26 },
  xAxis: { type: 'category', data: categories, boundaryGap: false, ...BASE_AXIS, splitLine: { show: false } },
  yAxis: {
    type: 'value',
    ...BASE_AXIS,
    axisLabel: {
      ...BASE_AXIS.axisLabel,
      formatter: (v) => (isPercent ? `${v}%` : v >= 1000 ? `${(v / 1000).toFixed(0)}K` : v),
    },
  },
  series: seriesList.map((s, idx) => ({
    name: s.name,
    type: 'line',
    smooth: false,
    symbol: 'circle',
    symbolSize: 5,
    emphasis: { scale: 1.45 },
    lineStyle: { width: 2.3, color: s.color || SAC_THEME.series[idx % SAC_THEME.series.length] },
    itemStyle: { color: s.color || SAC_THEME.series[idx % SAC_THEME.series.length], borderColor: '#FFFFFF', borderWidth: 1 },
    data: s.data,
  })),
});

export const buildComboOption = (
  categories,
  barName,
  barData,
  lineName,
  lineData,
  { currency = 'USD', lineIsPercent = false } = {}
) => ({
  tooltip: {
    ...BASE_TOOLTIP,
    axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(0,112,192,0.06)' } },
    formatter: (params) => {
      if (!Array.isArray(params) || params.length === 0) return '';
      const header = `<div style="font-weight:700;color:#12345A;margin-bottom:4px;border-bottom:1px solid #E6EEF6;padding-bottom:3px">${params[0].axisValue}</div>`;
      const lines = params.map((p) => {
        const val = p.seriesIndex === 1 && lineIsPercent
          ? `${Number(p.value).toFixed(1)}%`
          : fmtCompactCurrency(p.value, currency, true);
        return `<div style="display:flex;justify-content:space-between;gap:14px"><span>${p.marker}${p.seriesName}</span><strong>${val}</strong></div>`;
      });
      return header + lines.join('');
    },
  },
  legend: { show: true, top: 0, left: 'center', itemWidth: 11, itemHeight: 8, itemGap: 14, textStyle: { fontSize: 10, color: '#243447', fontFamily: FONT_FAMILY } },
  grid: { left: 48, right: 44, top: 32, bottom: 26 },
  xAxis: { type: 'category', data: categories, ...BASE_AXIS, splitLine: { show: false } },
  yAxis: [
    {
      type: 'value',
      ...BASE_AXIS,
      axisLabel: { ...BASE_AXIS.axisLabel, formatter: (v) => (v >= 1000 ? `${(v / 1000).toFixed(0)}K` : v) },
    },
    {
      type: 'value',
      ...BASE_AXIS,
      splitLine: { show: false },
      axisLabel: { ...BASE_AXIS.axisLabel, formatter: (v) => (lineIsPercent ? `${v}%` : fmtCompactCurrency(v, currency)) },
    },
  ],
  series: [
    {
      name: barName,
      type: 'bar',
      barMaxWidth: 30,
      cursor: 'pointer',
      itemStyle: { color: '#1769B0', borderRadius: [2, 2, 0, 0] },
      data: barData,
    },
    {
      name: lineName,
      type: 'line',
      yAxisIndex: 1,
      smooth: false,
      symbol: 'circle',
      symbolSize: 7,
      lineStyle: { width: 2.4, color: '#13A6A0' },
      itemStyle: { color: '#13A6A0', borderColor: '#FFFFFF', borderWidth: 2 },
      data: lineData,
    },
  ],
});

export const buildHorizontalBarOption = (
  labels,
  values,
  { currency = 'USD', isPercent = false, color = SAC_THEME.blue, showUnitLabel = true, highlightTop = false, varianceMeta = null } = {}
) => {
  const hasVariance = Boolean(Array.isArray(varianceMeta) && varianceMeta.some(Boolean));
  const yAxes = [
    {
      type: 'category',
      inverse: true,
      data: labels,
      axisLine: { lineStyle: { color: '#CBD5E1' } },
      axisTick: { show: false },
      axisLabel: {
        color: '#243447',
        fontSize: 9.8,
        fontFamily: FONT_FAMILY,
        formatter: (v) => (String(v).length > 16 ? `${String(v).slice(0, 15)}…` : v),
      },
    },
  ];

  if (hasVariance) {
    // Dedicated right-aligned variance column (never shifts with individual bar lengths!)
    yAxes.push({
      type: 'category',
      position: 'right',
      inverse: true,
      data: labels.map((_, i) => i),
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: {
        align: 'right',
        margin: 124,
        fontSize: 12,
        fontWeight: 700,
        fontFamily: FONT_FAMILY,
        formatter: (idxStr) => {
          const vm = varianceMeta[Number(idxStr)];
          if (!vm || !vm.label) return '';
          const styleKey = vm.status === 'favorable' ? 'fav' : vm.status === 'unfavorable' ? 'unfav' : 'neut';
          return `{${styleKey}|${vm.label}}`;
        },
        rich: {
          fav: { fontSize: 12, fontWeight: 700, color: '#16865B', fontFamily: FONT_FAMILY, align: 'right', width: 62 },
          unfav: { fontSize: 12, fontWeight: 700, color: '#D14352', fontFamily: FONT_FAMILY, align: 'right', width: 62 },
          neut: { fontSize: 12, fontWeight: 600, color: '#64748B', fontFamily: FONT_FAMILY, align: 'right', width: 62 },
        },
      },
    });
  }

  return {
    tooltip: {
      ...BASE_TOOLTIP,
      axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(0,112,192,0.06)' } },
      formatter: (params) => {
        const p = Array.isArray(params) ? params[0] : params;
        if (!p) return '';
        const valStr = isPercent ? `${Number(p.value).toFixed(1)}%` : fmtCompactCurrency(p.value, currency, true);
        const vm = varianceMeta?.[p.dataIndex];
        const baseLine = vm && vm.baseline !== null && vm.baseline !== undefined
          ? `<br/><span style="color:#64748B">Baseline:</span> <strong>${isPercent ? `${Number(vm.baseline).toFixed(1)}%` : fmtCompactCurrency(vm.baseline, currency, true)}</strong>`
          : '';
        const varLine = vm && vm.label
          ? `<br/><span style="color:#64748B">Variance:</span> <strong style="color:${vm.color || '#64748B'}">${vm.label}</strong>`
          : '';
        return `<strong style="color:#12345A">${p.name}</strong><br/><span style="color:#64748B">Actual:</span> <strong style="color:#1769B0">${valStr}</strong>${baseLine}${varLine}`;
      },
    },
    // Reserves 60px for longest bar value label + 12px gap + 60px fixed far-right variance column
    grid: { left: 108, right: hasVariance ? 132 : 58, top: 8, bottom: 16 },
    xAxis: {
      type: 'value',
      ...BASE_AXIS,
      axisLabel: {
        ...BASE_AXIS.axisLabel,
        formatter: (v) => (isPercent ? `${v}%` : v >= 1000 ? `${(v / 1000).toFixed(0)}K` : v),
      },
    },
    yAxis: yAxes,
    series: [
      {
        type: 'bar',
        yAxisIndex: 0,
        barMaxWidth: 18,
        cursor: 'pointer',
        emphasis: { itemStyle: { shadowBlur: 5, shadowColor: 'rgba(0,112,192,0.28)' } },
        itemStyle: { borderRadius: [0, 2, 2, 0] },
        label: showUnitLabel
          ? {
              show: true,
              position: 'right',
              fontSize: 10,
              fontWeight: 600,
              color: '#172B45',
              fontFamily: FONT_FAMILY,
              formatter: (p) => (isPercent ? `${Number(p.value).toFixed(1)}%` : fmtCompactCurrency(p.value, currency)),
            }
          : undefined,
        data: values.map((v, i) => ({
          value: v,
          itemStyle: {
            color: highlightTop ? (i === 0 ? '#102D4F' : i < 3 ? '#1769B0' : '#66A9DF') : color,
          },
        })),
      },
    ],
  };
};

export const buildStacked100BarOption = (yLabels, stackSeries) => ({
  color: ['#163A5F', '#1769C2', '#45A1D9', '#A8D5F2'],
  tooltip: {
    ...BASE_TOOLTIP,
    axisPointer: { type: 'shadow' },
    valueFormatter: (v) => `${Number(v).toFixed(1)}%`,
  },
  legend: { show: true, top: 0, left: 'center', itemWidth: 11, itemHeight: 8, itemGap: 14, textStyle: { fontSize: 10, color: '#243447', fontFamily: FONT_FAMILY } },
  grid: { left: 86, right: 16, top: 32, bottom: 20 },
  xAxis: {
    type: 'value',
    min: 0,
    max: 100,
    ...BASE_AXIS,
    axisLabel: { ...BASE_AXIS.axisLabel, formatter: '{value}%' },
  },
  yAxis: {
    type: 'category',
    inverse: true,
    data: yLabels,
    axisLine: { lineStyle: { color: '#CBD5E1' } },
    axisTick: { show: false },
    axisLabel: { color: '#243447', fontSize: 9.8, fontFamily: FONT_FAMILY },
  },
  series: stackSeries.map((s) => ({
    name: s.name,
    type: 'bar',
    stack: 'pct',
    barMaxWidth: 20,
    cursor: 'pointer',
    itemStyle: { borderColor: '#FFFFFF', borderWidth: 0.6 },
    data: s.data,
  })),
});

export const buildDonutOption = (
  items,
  centerTotalText = '',
  { center = ['50%', '50%'], innerRadius = '60%', outerRadius = '88%', subtitle = 'Total' } = {}
) => ({
  color: ['#12345A', '#1769C2', '#2589E8', '#6FB3F2', '#A8D5F2'],
  tooltip: {
    trigger: 'item',
    confine: true,
    backgroundColor: '#FFFFFF',
    borderColor: '#DCE6F1',
    borderWidth: 1,
    padding: [9, 12],
    textStyle: { color: '#172B45', fontSize: 11.5, fontFamily: FONT_FAMILY },
    extraCssText: 'border-left: 3px solid #1769C2; box-shadow: 0 8px 24px rgba(11,37,69,0.16); border-radius: 4px;',
    formatter: (p) => `<strong style="color:#12345A">${p.name}</strong><br/>${fmtCompactCurrency(p.value, 'USD', true)} <span style="color:#64748B">(${p.percent}%)</span>`,
  },
  series: [
    {
      type: 'pie',
      cursor: 'pointer',
      radius: [innerRadius, outerRadius],
      center,
      avoidLabelOverlap: true,
      emphasis: { scale: true, scaleSize: 4 },
      itemStyle: { borderColor: '#FFFFFF', borderWidth: 2 },
      label: { show: false },
      labelLine: { show: false },
      data: items,
    },
    ...(centerTotalText
      ? [
          {
            type: 'pie',
            silent: true,
            radius: ['0%', innerRadius],
            center,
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
              formatter: `{val|${centerTotalText}}\n{sub|${subtitle}}`,
              rich: {
                val: {
                  fontSize: 14,
                  fontWeight: 700,
                  color: '#163A5F',
                  fontFamily: FONT_FAMILY,
                  lineHeight: 18,
                  align: 'center',
                },
                sub: {
                  fontSize: 10,
                  fontWeight: 500,
                  color: '#657C93',
                  fontFamily: FONT_FAMILY,
                  lineHeight: 14,
                  align: 'center',
                },
              },
            },
            data: [{ value: 1, name: '' }],
          },
        ]
      : []),
  ],
});

export const buildWaterfallOption = (steps, { currency = 'USD' } = {}) => {
  const bases = [];
  const bars = [];
  const connectorCoords = [];
  let running = 0;

  steps.forEach((st, idx) => {
    let topEdge;
    if (st.type === 'total') {
      bases.push(0);
      bars.push({
        value: Math.abs(st.value),
        itemStyle: { color: st.color || SAC_THEME.blue, borderRadius: [2, 2, 0, 0] },
        rawVal: st.value,
      });
      running = st.value;
      topEdge = st.value;
    } else if (st.value >= 0) {
      bases.push(running);
      running += st.value;
      bars.push({
        value: st.value,
        itemStyle: { color: SAC_THEME.positive, borderRadius: [2, 2, 2, 2] },
        rawVal: st.value,
      });
      topEdge = running;
    } else {
      running += st.value;
      bases.push(Math.max(0, running));
      bars.push({
        value: Math.abs(st.value),
        itemStyle: { color: SAC_THEME.negative, borderRadius: [2, 2, 2, 2] },
        rawVal: st.value,
      });
      topEdge = running;
    }
    if (idx < steps.length - 1) {
      connectorCoords.push([
        { coord: [idx, topEdge] },
        { coord: [idx + 1, topEdge] },
      ]);
    }
  });

  const hasPlus = steps.some((s) => s.type === 'plus' && s.value > 0);
  const hasMinus = steps.some((s) => s.type === 'minus' || (s.type !== 'total' && s.value < 0));
  const wfLegend = [
    ...(hasPlus ? ['Increase'] : []),
    ...(hasMinus ? ['Decrease'] : []),
    'Total',
  ];

  return {
    tooltip: {
      ...BASE_TOOLTIP,
      axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(0,112,192,0.05)' } },
      formatter: (params) => {
        const bar = params.find((p) => p.seriesName === 'Value');
        if (!bar) return '';
        const raw = bar.data.rawVal;
        const prefix = steps[bar.dataIndex]?.type !== 'total' && raw > 0 ? '+' : '';
        return `<strong>${bar.name}</strong><br/>${prefix}${fmtCompactCurrency(raw, currency, true)}`;
      },
    },
    legend: {
      show: true,
      top: 0,
      left: 'center',
      itemWidth: 10,
      itemHeight: 8,
      itemGap: 14,
      data: wfLegend,
      textStyle: { fontSize: 10, color: '#243447', fontFamily: FONT_FAMILY },
    },
    grid: { left: 48, right: 12, top: 32, bottom: 26 },
    xAxis: { type: 'category', data: steps.map((s) => s.label), ...BASE_AXIS, splitLine: { show: false } },
    yAxis: {
      type: 'value',
      ...BASE_AXIS,
      axisLabel: { ...BASE_AXIS.axisLabel, formatter: (v) => (v >= 1000 ? `${(v / 1000).toFixed(0)}K` : v) },
    },
    series: [
      {
        name: 'Base',
        type: 'bar',
        stack: 'wf',
        itemStyle: { color: 'transparent', borderColor: 'transparent' },
        emphasis: { itemStyle: { color: 'transparent', borderColor: 'transparent' } },
        data: bases,
      },
      {
        name: 'Value',
        type: 'bar',
        stack: 'wf',
        barMaxWidth: 44,
        cursor: 'pointer',
        markLine: connectorCoords.length > 0
          ? {
              silent: true,
              symbol: ['none', 'none'],
              lineStyle: { type: 'dotted', color: '#94A3B8', width: 1 },
              label: { show: false },
              data: connectorCoords,
            }
          : undefined,
        label: {
          show: true,
          position: 'top',
          fontSize: 9.5,
          fontWeight: 700,
          color: '#17365D',
          fontFamily: FONT_FAMILY,
          formatter: (p) => {
            const raw = p.data.rawVal;
            const prefix = steps[p.dataIndex]?.type !== 'total' && raw > 0 ? '+' : '';
            return `${prefix}${fmtCompactCurrency(raw, currency)}`;
          },
        },
        data: bars,
      },
      ...(hasPlus ? [{ name: 'Increase', type: 'bar', data: [], itemStyle: { color: SAC_THEME.positive } }] : []),
      ...(hasMinus ? [{ name: 'Decrease', type: 'bar', data: [], itemStyle: { color: SAC_THEME.negative } }] : []),
      { name: 'Total', type: 'bar', data: [], itemStyle: { color: SAC_THEME.blue } },
    ],
  };
};

export const buildParetoOption = (labels, values, cumulativePct, { currency = 'USD' } = {}) => ({
  tooltip: {
    ...BASE_TOOLTIP,
    axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(0,112,192,0.06)' } },
    formatter: (params) => {
      if (!Array.isArray(params) || !params[0]) return '';
      const rev = params[0]?.value;
      const cum = params[1]?.value;
      const cls = cum <= 80 ? 'Class A' : cum <= 95 ? 'Class B' : 'Class C';
      return `<strong>${params[0].axisValue}</strong> (${cls})<br/>Revenue: <strong>${fmtCompactCurrency(rev, currency, true)}</strong><br/>Cumulative: <strong>${Number(cum).toFixed(1)}%</strong>`;
    },
  },
  legend: {
    show: true,
    top: 0,
    left: 'center',
    itemWidth: 10,
    itemHeight: 8,
    itemGap: 12,
    data: ['Class A (≤80%)', 'Class B (≤95%)', 'Class C (>95%)', 'Cumulative %'],
    textStyle: { fontSize: 9.8, color: '#243447', fontFamily: FONT_FAMILY },
  },
  grid: { left: 46, right: 40, top: 30, bottom: 32 },
  xAxis: {
    type: 'category',
    data: labels,
    ...BASE_AXIS,
    splitLine: { show: false },
    axisLabel: { ...BASE_AXIS.axisLabel, rotate: labels.length > 6 ? 20 : 0, formatter: (v) => (String(v).length > 10 ? `${String(v).slice(0, 9)}…` : v) },
  },
  yAxis: [
    {
      type: 'value',
      ...BASE_AXIS,
      axisLabel: { ...BASE_AXIS.axisLabel, formatter: (v) => fmtCompactCurrency(v, currency) },
    },
    {
      type: 'value',
      min: 0,
      max: 100,
      ...BASE_AXIS,
      splitLine: { show: false },
      axisLabel: { ...BASE_AXIS.axisLabel, formatter: '{value}%' },
    },
  ],
  series: [
    {
      name: 'Revenue',
      type: 'bar',
      barMaxWidth: 28,
      cursor: 'pointer',
      data: values.map((v, i) => ({
        value: v,
        itemStyle: {
          borderRadius: [2, 2, 0, 0],
          color: cumulativePct[i] <= 80 ? SAC_THEME.navy : cumulativePct[i] <= 95 ? SAC_THEME.blue : SAC_THEME.lightBlue,
        },
      })),
    },
    { name: 'Class A (≤80%)', type: 'bar', data: [], itemStyle: { color: SAC_THEME.navy } },
    { name: 'Class B (≤95%)', type: 'bar', data: [], itemStyle: { color: SAC_THEME.blue } },
    { name: 'Class C (>95%)', type: 'bar', data: [], itemStyle: { color: SAC_THEME.lightBlue } },
    {
      name: 'Cumulative %',
      type: 'line',
      yAxisIndex: 1,
      symbol: 'circle',
      symbolSize: 4.5,
      lineStyle: { width: 2, color: '#243447' },
      itemStyle: { color: '#243447', borderColor: '#fff', borderWidth: 1 },
      markLine: {
        silent: true,
        symbol: ['none', 'none'],
        lineStyle: { color: SAC_THEME.targetLine, type: 'dashed', width: 1.2 },
        label: { formatter: '80%', position: 'insideEndTop', fontSize: 8.5, color: '#1F78B4' },
        data: [{ yAxis: 80 }],
      },
      data: cumulativePct,
    },
  ],
});
