import ReactECharts from 'echarts-for-react';
import { Info } from 'lucide-react';
import { resolveSacChartType } from '../../utils/sacVisualizationRegistry';

const ChartCard = ({
  title,
  subtitle = '',
  sacType = 'bar_column',
  option = null,
  height = 230,
  unavailable = false,
  unavailableMessage = '',
  empty = false,
  emptyMessage = 'No records match the active filters.',
  footerNote = '',
  headerExtra = null,
  interactive = false,
  selected = false,
  onChartClick = null,
  children = null,
}) => {
  const sacInfo = resolveSacChartType(sacType);
  const onEvents = onChartClick ? { click: onChartClick } : undefined;

  return (
    <article
      className={`sac-card ${interactive ? 'is-interactive' : ''} ${selected ? 'is-selected' : ''}`}
      data-sac-widget={sacInfo.type}
      title={sacInfo.remapped ? sacInfo.reason : `SAC Widget: ${sacInfo.def.sacName}`}
    >
      <div className="sac-card-header">
        <h3 className="sac-card-title" title={title}>{title}</h3>
        <div className="sac-card-header-right">
          {interactive && !unavailable && !empty && (
            <span className="sac-interactive-hint" title="Click a bar, slice, or point to cross-filter the dashboard">
              Click to filter
            </span>
          )}
          {subtitle && <span className="sac-card-subtitle">{subtitle}</span>}
          {headerExtra}
        </div>
      </div>

      <div className="sac-card-body" style={{ height: `${height}px` }}>
        {unavailable ? (
          <div className="sac-unavailable-box">
            <Info size={16} color="#0070C0" style={{ flexShrink: 0 }} aria-hidden="true" />
            <div>
              <div className="sac-unavailable-title">Metadata Not Available in Model</div>
              <div className="sac-unavailable-desc">{unavailableMessage}</div>
            </div>
          </div>
        ) : empty ? (
          <div className="sac-empty-box">{emptyMessage}</div>
        ) : children ? (
          children
        ) : option ? (
          <ReactECharts
            option={{ animation: true, animationDuration: 260, ...option }}
            notMerge={true}
            style={{ height: '100%', width: '100%' }}
            opts={{ renderer: 'svg' }}
            onEvents={onEvents}
          />
        ) : (
          <div className="sac-empty-box">{emptyMessage}</div>
        )}
      </div>

      {footerNote && <div className="sac-card-footnote">{footerNote}</div>}
    </article>
  );
};

export default ChartCard;
