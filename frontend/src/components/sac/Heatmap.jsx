import ReactECharts from 'echarts-for-react';
import { Info } from 'lucide-react';
import { classifyHeatmapCell, computeOutlierSafeBounds } from '../../utils/heatmapFormatting';

const Heatmap = ({
  title,
  subtitle = '',
  xLabels = [],
  yLabels = [],
  data = [], // [[xIdx, yIdx, value], ...]
  cellMeta = null, // optional { "xIdx_yIdx": { baseline, varianceLabel, status, color } }
  conditionalFormatting = null, // validated backend heatmap_intelligence config
  onCellClick = null, // optional ({ xLabel, yLabel, xIdx, yIdx, value }) => void
  height = 230,
  valueFormatter = (v) => String(v),
  colorScale = 'sequential', // sequential | diverging
  unavailable = false,
  unavailableMessage = '',
  emptyMessage = 'Insufficient cross-dimensional records.',
  footerNote = '',
}) => {
  const vals = data.map((d) => Number(d[2])).filter((n) => Number.isFinite(n));
  const bounds = computeOutlierSafeBounds(vals);
  const minVal = bounds.min;
  const maxVal = bounds.max;
  const hasVarianceBadges = Boolean(cellMeta && Object.keys(cellMeta).length > 0);
  const showInlineVariance = hasVarianceBadges && yLabels.length <= 7 && xLabels.length <= 6;
  const computedHeight = Math.max(height, yLabels.length * (showInlineVariance ? 44 : 36) + 52);
  const isBandsMode = conditionalFormatting?.mode === 'threshold_bands' && Array.isArray(conditionalFormatting?.bands) && conditionalFormatting.bands.length > 0;

  const inRangeColors =
    (Array.isArray(conditionalFormatting?.palette) && conditionalFormatting.palette.length >= 2)
      ? conditionalFormatting.palette
      : colorScale === 'diverging'
        ? ['#D04452', '#F5CDD1', '#F4F8FD', '#A8D5F2', '#1769C2', '#102A43']
        : ['#EAF4FF', '#A8D5F2', '#45A1D9', '#1769C2', '#163A5F', '#102A43'];

  const option = {
    animation: true,
    animationDuration: 240,
    tooltip: {
      position: (point, _params, _dom, _rect, size) => {
        // Place tooltip beside the hovered cell and confine inside viewport so it never covers the cell
        const [px, py] = point;
        const [tw, th] = size.contentSize;
        const [vw, vh] = size.viewSize;
        const x = px + tw + 16 < vw ? px + 14 : Math.max(8, px - tw - 14);
        const y = Math.max(8, Math.min(vh - th - 8, py - th / 2));
        return [x, y];
      },
      confine: true,
      triggerOn: 'mousemove|click',
      backgroundColor: '#FFFFFF',
      borderColor: '#D8E5F1',
      borderWidth: 1,
      padding: [9, 12],
      textStyle: { color: '#20364D', fontSize: 11.5, fontFamily: "'Inter', 'IBM Plex Sans', system-ui, sans-serif" },
      extraCssText: 'border-left: 3px solid #1769C2; box-shadow: 0 8px 24px rgba(16,42,67,0.16); border-radius: 4px;',
      formatter: (p) => {
        const x = xLabels[p.value[0]] ?? '';
        const y = yLabels[p.value[1]] ?? '';
        const m = cellMeta?.[`${p.value[0]}_${p.value[1]}`];
        const cls = classifyHeatmapCell(p.value[2], conditionalFormatting, minVal, maxVal);
        const bandLine = cls.bandLabel
          ? `<br/>Classification: <strong>${cls.bandLabel}</strong>`
          : '';
        const baseLine = m && m.baseline !== null && m.baseline !== undefined
          ? `<br/>Baseline: <strong>${valueFormatter(m.baseline)}</strong>`
          : '';
        const varLine = m && m.varianceLabel
          ? `<br/>Variance: <strong style="color:${m.color || '#64748B'}">${m.varianceLabel}</strong>`
          : '';
        return `<strong style="color:#163A5F">${y}</strong> <span style="color:#657C93">× ${x}</span><br/>Actual: <strong style="color:#1769C2">${valueFormatter(p.value[2])}</strong>${baseLine}${varLine}${bandLine}`;
      },
    },
    grid: { left: 118, right: 14, top: 28, bottom: 10, containLabel: false },
    xAxis: {
      type: 'category',
      position: 'top',
      data: xLabels,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: {
        color: '#243447',
        fontSize: 9.8,
        fontWeight: 600,
        interval: 0,
        formatter: (v) => (String(v).length > 13 ? `${String(v).slice(0, 12)}…` : v),
      },
      splitArea: { show: false },
    },
    yAxis: {
      type: 'category',
      data: yLabels,
      inverse: true,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: {
        color: '#243447',
        fontSize: 9.8,
        fontWeight: 600,
        formatter: (v) => (String(v).length > 14 ? `${String(v).slice(0, 13)}…` : v),
      },
      splitArea: { show: false },
    },
    visualMap: {
      show: false,
      min: minVal === maxVal ? 0 : minVal,
      max: maxVal === 0 ? 1 : maxVal,
      inRange: { color: inRangeColors },
    },
    series: [
      {
        type: 'heatmap',
        data: data.map((d) => {
          const v = Number(d[2]);
          if (conditionalFormatting) {
            const cls = classifyHeatmapCell(v, conditionalFormatting, minVal, maxVal);
            return {
              value: d,
              itemStyle: { color: cls.color, borderColor: '#FFFFFF', borderWidth: 2, borderRadius: 2 },
              label: { color: cls.textColor },
            };
          }
          const range = (maxVal - minVal) || 1;
          const t = (v - minVal) / range;
          const isDark =
            colorScale === 'diverging'
              ? (t > 0.72 || t < 0.2)
              : t > 0.58;
          return {
            value: d,
            label: { color: isDark ? '#FFFFFF' : '#17365D' },
          };
        }),
        itemStyle: { borderColor: '#FFFFFF', borderWidth: 2, borderRadius: 2 },
        label: {
          show: true,
          fontSize: 9.5,
          fontWeight: 700,
          lineHeight: 13,
          formatter: (p) => {
            const valStr = valueFormatter(p.value[2]);
            if (!showInlineVariance) return valStr;
            const m = cellMeta?.[`${p.value[0]}_${p.value[1]}`];
            if (!m || !m.varianceLabel) return valStr;
            const styleKey = m.status === 'favorable' ? 'fav' : m.status === 'unfavorable' ? 'unfav' : 'neut';
            return `${valStr}\n{${styleKey}|${m.varianceLabel}}`;
          },
          rich: {
            fav: { fontSize: 8.2, fontWeight: 700, color: '#16865B', backgroundColor: 'rgba(255,255,255,0.92)', padding: [0, 3], borderRadius: 2 },
            unfav: { fontSize: 8.2, fontWeight: 700, color: '#D14352', backgroundColor: 'rgba(255,255,255,0.92)', padding: [0, 3], borderRadius: 2 },
            neut: { fontSize: 8.2, fontWeight: 600, color: '#64748B', backgroundColor: 'rgba(255,255,255,0.92)', padding: [0, 3], borderRadius: 2 },
          },
        },
        emphasis: {
          itemStyle: { shadowBlur: 6, shadowColor: 'rgba(23, 54, 93, 0.35)' },
        },
      },
    ],
  };

  const onEvents = onCellClick
    ? {
        click: (p) => {
          if (Array.isArray(p?.value)) {
            onCellClick({
              xIdx: p.value[0],
              yIdx: p.value[1],
              xLabel: xLabels[p.value[0]],
              yLabel: yLabels[p.value[1]],
              value: p.value[2],
            });
          }
        },
      }
    : undefined;

  return (
    <article className={`sac-card ${onCellClick ? 'is-interactive' : ''}`}>
      <div className="sac-card-header">
        <h3 className="sac-card-title" title={title}>{title}</h3>
        <div className="sac-card-header-right">
          {!unavailable && data.length > 0 && isBandsMode ? (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.62rem', color: '#475569', flexWrap: 'wrap' }} aria-label="Threshold bands legend">
              {conditionalFormatting.bands.map((b, bi) => (
                <span key={bi} style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                  <span style={{ width: '9px', height: '9px', borderRadius: '2px', background: b.color, border: '1px solid rgba(15,23,42,0.14)' }} />
                  <span>{b.label}</span>
                </span>
              ))}
              {hasVarianceBadges && (
                <span style={{ borderLeft: '1px solid #DCE6F1', paddingLeft: '6px', color: '#64748B' }}>
                  <span style={{ color: '#16865B', fontWeight: 700 }}>+</span> fav · <span style={{ color: '#D14352', fontWeight: 700 }}>-</span> unfav
                </span>
              )}
            </span>
          ) : !unavailable && data.length > 0 ? (
            <span className="sac-hm-scale" aria-hidden="true" title={conditionalFormatting?.legend_label || 'Color intensity scale'}>
              <span>Low</span>
              <span
                className="sac-hm-bar"
                style={{
                  background: colorScale === 'diverging'
                    ? 'linear-gradient(90deg, #D04452 0%, #F4F8FD 50%, #102A43 100%)'
                    : 'linear-gradient(90deg, #EAF4FF 0%, #45A1D9 50%, #102A43 100%)',
                }}
              />
              <span>High</span>
            </span>
          ) : null}
          {subtitle && <span className="sac-card-subtitle">{subtitle}</span>}
        </div>
      </div>

      <div className="sac-card-body" style={{ height: `${computedHeight}px` }}>
        {unavailable ? (
          <div className="sac-unavailable-box">
            <Info size={16} color="#0070C0" style={{ flexShrink: 0 }} aria-hidden="true" />
            <div>
              <div className="sac-unavailable-title">Metadata Not Available in Model</div>
              <div className="sac-unavailable-desc">{unavailableMessage}</div>
            </div>
          </div>
        ) : data.length === 0 ? (
          <div className="sac-empty-box">{emptyMessage}</div>
        ) : (
          <ReactECharts
            option={option}
            notMerge={true}
            style={{ height: '100%', width: '100%' }}
            opts={{ renderer: 'svg' }}
            onEvents={onEvents}
          />
        )}
      </div>

      {footerNote && <div className="sac-card-footnote">{footerNote}</div>}
    </article>
  );
};

export default Heatmap;
