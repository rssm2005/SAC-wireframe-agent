/**
 * Centralized SACVisualizationRegistry (Frontend Validation Layer).
 *
 * Mirrors `utils/sac_visualization_registry.py` so every chart rendered in the
 * React/ECharts preview is guaranteed to correspond to a verified native SAP
 * Analytics Cloud Story Builder widget.
 */

export const SAC_REGISTRY_VERSION = '1.0.0';

export const SAC_VERIFIED_WIDGETS = {
  bar_column: { sacName: 'Bar / Column', category: 'comparison', supportsTopN: true, supportsDualAxis: false },
  stacked_bar_column: { sacName: 'Stacked Bar / Column', category: 'comparison', supportsTopN: true, supportsDualAxis: false },
  line: { sacName: 'Line', category: 'trend', supportsTopN: false, supportsDualAxis: false },
  time_series: { sacName: 'Time Series', category: 'trend', supportsTopN: false, supportsDualAxis: false },
  area: { sacName: 'Area', category: 'trend', supportsTopN: false, supportsDualAxis: false },
  stacked_area: { sacName: 'Stacked Area', category: 'trend', supportsTopN: false, supportsDualAxis: false },
  combination_column_line: { sacName: 'Combination Column & Line', category: 'comparison', supportsTopN: true, supportsDualAxis: true },
  combination_stacked_column_line: { sacName: 'Combination Stacked Column & Line', category: 'comparison', supportsTopN: true, supportsDualAxis: true },
  pie: { sacName: 'Pie', category: 'distribution', supportsTopN: true, supportsDualAxis: false },
  donut: { sacName: 'Donut (Pie Ring)', category: 'distribution', supportsTopN: true, supportsDualAxis: false },
  scatterplot: { sacName: 'Scatterplot', category: 'correlation', supportsTopN: false, supportsDualAxis: false },
  bubble: { sacName: 'Bubble', category: 'correlation', supportsTopN: false, supportsDualAxis: false },
  waterfall: { sacName: 'Waterfall', category: 'comparison', supportsTopN: false, supportsDualAxis: false },
  numeric_point: { sacName: 'Numeric Point', category: 'indicator', supportsTopN: false, supportsDualAxis: false },
  bullet: { sacName: 'Bullet', category: 'comparison', supportsTopN: true, supportsDualAxis: false },
  heat_map: { sacName: 'Heat Map', category: 'distribution', supportsTopN: false, supportsDualAxis: false },
  table: { sacName: 'Table / Crosstab', category: 'table', supportsTopN: true, supportsDualAxis: false },
};

export const SAC_DISALLOWED_REMAPS = {
  sankey: { target: 'table', reason: 'Sankey excluded by strict SAC registry; remapped to Table.' },
  tree_map: { target: 'bar_column', reason: 'Treemap excluded by strict SAC registry; remapped to Bar / Column.' },
  treemap: { target: 'bar_column', reason: 'Treemap excluded by strict SAC registry; remapped to Bar / Column.' },
  sunburst: { target: 'donut', reason: 'Sunburst unsupported natively in SAC; remapped to Donut.' },
  radar: { target: 'bar_column', reason: 'Radar excluded by strict SAC registry; remapped to Bar / Column.' },
  funnel: { target: 'bar_column', reason: 'Funnel excluded by strict SAC registry; remapped to Bar / Column.' },
  box_plot: { target: 'table', reason: 'Box plot excluded by strict SAC registry; remapped to Table.' },
  marimekko: { target: 'stacked_bar_column', reason: 'Marimekko excluded by strict SAC registry; remapped to Stacked Bar / Column.' },
  histogram: { target: 'bar_column', reason: 'Histogram excluded by strict SAC registry; remapped to Bar / Column.' },
  cluster_bubble: { target: 'bubble', reason: 'Cluster Bubble remapped to Bubble.' },
  gauge: { target: 'numeric_point', reason: 'Gauge remapped to Numeric Point.' },
  pareto: { target: 'combination_column_line', reason: 'Pareto rendered via native SAC Combination Column & Line.' },
  custom_svg: { target: 'table', reason: 'Custom SVG disallowed; remapped to Table.' },
  custom_html: { target: 'table', reason: 'Custom HTML disallowed; remapped to Table.' },
};

export function isSacCompatible(chartType) {
  const key = String(chartType || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  return Boolean(SAC_VERIFIED_WIDGETS[key]);
}

export function resolveSacChartType(chartType) {
  const key = String(chartType || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (SAC_VERIFIED_WIDGETS[key]) {
    return { type: key, def: SAC_VERIFIED_WIDGETS[key], remapped: false, reason: null };
  }
  const remap = SAC_DISALLOWED_REMAPS[key];
  if (remap) {
    return { type: remap.target, def: SAC_VERIFIED_WIDGETS[remap.target], remapped: true, reason: remap.reason };
  }
  return {
    type: 'bar_column',
    def: SAC_VERIFIED_WIDGETS.bar_column,
    remapped: true,
    reason: `Unknown chart type '${chartType}' remapped to native SAC Bar / Column.`,
  };
}
