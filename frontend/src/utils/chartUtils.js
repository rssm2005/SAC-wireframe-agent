export const generateChartTitle = (bindings, chartType) => {
  if (chartType === 'table') return "Table";

  if (!bindings) return "";

  const measures = bindings.measures || [];
  const dimensions = bindings.dimensions || [];

  const formatList = (list) => {
    if (list.length === 0) return "";
    if (list.length === 1) return list[0];
    if (list.length === 2) return `${list[0]} & ${list[1]}`;
    return `${list.slice(0, -1).join(', ')} & ${list[list.length - 1]}`;
  };

  const measureStr = formatList(measures);
  const dimensionStr = formatList(dimensions);

  if (measures.length > 0 && dimensions.length > 0) {
    return `${measureStr} by ${dimensionStr}`;
  } else if (measures.length > 0) {
    return `${measureStr}`;
  } else if (dimensions.length > 0) {
    return `${dimensionStr}`;
  }

  return CHART_TYPE_LABELS[chartType] || "Custom Chart";
};

export const CHART_TYPE_LABELS = {
  bar_column: "Bar / Column",
  line: "Line Chart",
  numeric_point: "Numeric Point (KPI)",
  gauge: "Gauge",
  combination_column_line: "Combo Column & Line",
  pareto: "Pareto Chart",
  stacked_bar_column: "Stacked Bar / Column",
  combination_stacked_column_line: "Combo Stacked & Line",
  area: "Area Chart",
  stacked_area: "Stacked Area",
  pie: "Pie Chart",
  donut: "Donut Chart",
  bullet: "Bullet Chart",
  time_series: "Time Series",
  heat_map: "Heat Map",
  waterfall: "Waterfall",
  tree_map: "Tree Map",
  box_plot: "Box Plot",
  marimekko: "Marimekko",
  bubble: "Bubble Chart",
  histogram: "Histogram",
  scatterplot: "Scatterplot",
  cluster_bubble: "Cluster Bubble",
  radar: "Radar Chart",
  funnel: "Funnel Chart",
  sankey: "Sankey Diagram",
  table: "Table",
};

/**
 * Recomputes clean, non-overlapping canvas layout coordinates for KPI cards,
 * matching builder.py and SAC 24-column grid proportions (1/2/3/4 KPIs fill the row).
 */
export const recomputeKpiCoordinates = (kpis = [], pageId = 'page_1') => {
  const numKpis = kpis.length;
  let kpiW = 360;
  let kpiStep = 384;
  if (numKpis <= 1) {
    kpiW = 1536;
    kpiStep = 1536;
  } else if (numKpis === 2) {
    kpiW = 756;
    kpiStep = 780;
  } else if (numKpis === 3) {
    kpiW = 480;
    kpiStep = 512;
  }
  return kpis.map((kpi, idx) => ({
    ...kpi,
    order: idx + 1,
    pageId: kpi.pageId || pageId,
    layout: {
      ...(kpi.layout || {}),
      order: idx + 1,
      x: 32 + (idx % 4) * kpiStep,
      y: 40 + Math.floor(idx / 4) * 200,
      width: kpiW,
      height: 180,
    },
  }));
};

/**
 * Recomputes clean, non-overlapping 24-column-equivalent canvas coordinates (x, y, width, height, order)
 * while preserving full-width tables (1536x480), 3-up visuals (480x420), and user half/full width spans.
 */
export const recomputeCanvasCoordinates = (widgets = [], hasKpis = false) => {
  const visualTypes = new Set(['pie', 'donut', 'gauge', 'tree_map']);
  const allVisuals = !hasKpis && widgets.length > 0 && widgets.length <= 3 && widgets.every((w) => visualTypes.has(w.type));
  if (allVisuals) {
    return widgets.map((w, idx) => ({
      ...w,
      order: idx + 1,
      layout: {
        ...(w.layout || {}),
        order: idx + 1,
        x: 32 + idx * 504,
        y: 40,
        width: 480,
        height: 420,
      },
    }));
  }

  let curX = 32;
  let curY = hasKpis ? 240 : 40;
  let rowMaxH = 0;

  return widgets.map((w, idx) => {
    const isFull = w.type === 'table' || (w.layout?.width >= 1200);
    const width = isFull ? 1536 : 740;
    const height = w.type === 'table'
      ? 480
      : (w.layout?.height && w.layout.height >= 200 && w.layout.height <= 600
          ? w.layout.height
          : (hasKpis ? 295 : 320));

    if (isFull && curX !== 32) {
      curX = 32;
      curY += rowMaxH + 24;
      rowMaxH = 0;
    } else if (!isFull && curX + width > 1568) {
      curX = 32;
      curY += rowMaxH + 24;
      rowMaxH = 0;
    }

    const box = {
      ...(w.layout || {}),
      order: idx + 1,
      x: curX,
      y: curY,
      width,
      height,
    };

    if (isFull) {
      curX = 32;
      curY += height + 24;
      rowMaxH = 0;
    } else {
      rowMaxH = Math.max(rowMaxH, height);
      curX += 764;
    }

    return {
      ...w,
      order: idx + 1,
      layout: box,
    };
  });
};
