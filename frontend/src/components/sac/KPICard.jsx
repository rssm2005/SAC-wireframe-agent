import KPITrendIndicator from './KPITrendIndicator';
import { Pencil } from 'lucide-react';
import { KPI_COLORS } from '../../utils/kpiSemantics.js';

function normalizeStatus(status, tone, delta) {
  if (status && typeof status === 'object') {
    const perf = status.performanceStatus || 'neutral';
    return {
      performanceStatus: perf,
      trendDirection: status.trendDirection || null,
      color: status.color || KPI_COLORS[perf] || KPI_COLORS.neutral,
      formattedVariance: status.formattedVariance || delta || '',
    };
  }

  let perf = 'neutral';
  if (tone === 'positive' || tone === 'favourable') perf = 'favourable';
  else if (tone === 'negative' || tone === 'unfavourable') perf = 'unfavourable';
  else if (tone === 'unavailable') perf = 'unavailable';

  return {
    performanceStatus: perf,
    trendDirection: null,
    color: KPI_COLORS[perf] || KPI_COLORS.neutral,
    formattedVariance: delta || '',
  };
}

/**
 * Standardized Enterprise SAC Numeric Point KPI Tile.
 *
 * Fixed uniform layout contract across all 10 dashboard pages:
 * - Top row:    KPI title (left) + currency/unit (right)
 * - Main row:   Large tabular KPI value (left) + compact KPITrendIndicator (right)
 * - Bottom row: Comparison/context (left) + signed variance badge (right)
 *
 * Sparkline, arrowhead, and variance badge always share the exact same semantic colour.
 */
function sanitizeDisplayUnit(rawUnit) {
  if (!rawUnit) return '';
  const s = String(rawUnit).trim();
  const low = s.toLowerCase();
  // Never leak CDS technical field names like TRANSACTIONCURRENCY or ORDERQUANTITYUNIT into KPI headers
  if (s.length > 6 && (low.includes('currency') || low.includes('quantityunit') || low.includes('uom') || low.includes('_field'))) {
    return '';
  }
  return s;
}

const KPICard = ({
  title,
  value = '—',
  unit = '',
  comparison = '',
  delta = '',
  status = null,              // Result of getKPIStatus(def, current, comparison)
  tone = 'neutral',           // Legacy fallback: 'positive' | 'negative' | 'neutral' | 'unavailable'
  historicalValues = null,    // Preferred: real chronological historical observations
  trendData = null,           // Alias for historicalValues
  trendDirection = null,      // Explicit direction override if separate from line OLS
  tooltip = '',
  unavailable = false,
  unavailableHint = '',
  onEdit = null,
}) => {
  const displayUnit = sanitizeDisplayUnit(unit);
  const resolved = normalizeStatus(status, tone, delta);
  const series = Array.isArray(historicalValues) ? historicalValues : trendData;
  const varianceText = resolved.formattedVariance;
  const hasMissingValue = value === null || value === undefined || value === '' || value === '—' || String(value) === 'NaN';
  const isUnavailable = unavailable || hasMissingValue;
  const unavailableReason = unavailableHint || 'Measure or calculation unavailable in selected CDS View';

  const statusClass = resolved.performanceStatus === 'favourable'
    ? 'positive'
    : resolved.performanceStatus === 'unfavourable'
      ? 'negative'
      : 'neutral';

  const titleTooltip = tooltip || (
    isUnavailable
      ? unavailableReason
      : `${title}: ${value}${displayUnit ? ` ${displayUnit}` : ''}${comparison ? ` | ${comparison}` : ''}${varianceText ? ` (${varianceText})` : ''}`
  );

  return (
    <article
      className={`sac-kpi-card ${isUnavailable ? 'tone-unavailable' : ''}`}
      title={titleTooltip}
      data-performance-status={isUnavailable ? 'unavailable' : resolved.performanceStatus}
    >
      <div className="sac-kpi-top-row" style={{ alignItems: 'flex-start' }}>
        <span className="sac-kpi-title" title={title}>{title}</span>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', flexShrink: 0, marginTop: '1px' }}>
          {!isUnavailable && displayUnit && <span className="sac-kpi-unit">{displayUnit}</span>}
          {onEdit && (
            <button
              type="button"
              className="sac-kpi-edit-btn"
              onClick={(e) => {
                e.stopPropagation();
                onEdit();
              }}
              title={`Edit ${title}`}
              aria-label={`Edit ${title}`}
            >
              <Pencil size={10} />
            </button>
          )}
        </div>
      </div>

      <div className="sac-kpi-mid">
        <span className={`sac-kpi-value ${isUnavailable ? 'muted' : ''}`}>
          {isUnavailable ? 'Unavailable' : value}
        </span>
        {!isUnavailable && Array.isArray(series) && series.length >= 2 && (
          <KPITrendIndicator
            historicalValues={series}
            performanceStatus={resolved.performanceStatus}
            trendDirection={trendDirection || resolved.trendDirection}
            color={resolved.color}
          />
        )}
      </div>

      <div className="sac-kpi-bottom">
        <span className="sac-kpi-comp" title={isUnavailable ? unavailableReason : comparison}>
          {isUnavailable ? unavailableReason : comparison}
        </span>
        {!isUnavailable && varianceText && (
          <span
            className={`sac-kpi-delta ${statusClass}`}
            style={{ color: resolved.color }}
          >
            {varianceText}
          </span>
        )}
      </div>
    </article>
  );
};

export default KPICard;
