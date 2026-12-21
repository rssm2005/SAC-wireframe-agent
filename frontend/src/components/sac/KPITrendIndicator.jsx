import { KPI_COLORS, computeHistoricalTrendDirection } from '../../utils/kpiSemantics.js';

const WIDTH = 70;
const HEIGHT = 30;
const PAD_L = 4;
const PAD_R = 10;
const PAD_T = 7;
const PAD_B = 7;
const STROKE_WIDTH = 2.2;
const CHEVRON_LEN = 7.5;
const CHEVRON_ANGLE = (36 * Math.PI) / 180; // ~36° sweep for crisp financial chevron

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

/**
 * Reusable miniature KPI trend indicator.
 *
 * Design specification:
 * - Straight-segment angular zigzag `<polyline>` only (NO curves, bezier paths,
 *   smoothing, spline interpolation, endpoint dots, circles, or filled triangles).
 * - Dimensions: 70×30 with consistent SVG `viewBox="0 0 70 30"`.
 * - Stroke: 2.2px, rounded line caps and joins.
 * - Integral open chevron arrowhead (~7.5px) attached directly to the final endpoint
 *   and aligned strictly with the final segment direction (zero floating shapes, zero clipping).
 * - Colour strictly mirrors `performanceStatus` (#13865C favourable, #D04452 unfavourable,
 *   #718096 neutral) while direction accurately reflects the actual movement.
 * - Returns `null` when fewer than 2 valid chronological observations exist.
 */
const KPITrendIndicator = ({
  historicalValues = [],
  performanceStatus = 'neutral', // 'favourable' | 'unfavourable' | 'neutral' | 'unavailable'
  trendDirection = null,         // optional override: 'increasing' | 'decreasing' | 'flat' | 'unavailable'
  color = null,
}) => {
  if (!Array.isArray(historicalValues)) return null;

  const clean = historicalValues
    .map((v) => (v === null || v === undefined || v === '' ? NaN : Number(v)))
    .filter((n) => Number.isFinite(n))
    .slice(-7); // Preserve last 5–7 real chronological observations

  if (clean.length < 2) return null;

  const min = Math.min(...clean);
  const max = Math.max(...clean);
  const range = max - min;
  const isFlatData = range === 0;

  const resolvedDirection = trendDirection
    && trendDirection !== 'unavailable'
    ? trendDirection
    : computeHistoricalTrendDirection(clean);

  const resolvedStatus = (
    performanceStatus === 'favourable'
    || performanceStatus === 'unfavourable'
    || performanceStatus === 'neutral'
  )
    ? performanceStatus
    : 'neutral';

  const strokeColor = color || KPI_COLORS[resolvedStatus] || KPI_COLORS.neutral;

  const plotW = WIDTH - PAD_L - PAD_R;
  const plotH = HEIGHT - PAD_T - PAD_B;

  const pts = clean.map((n, i) => {
    const x = PAD_L + (i / (clean.length - 1)) * plotW;
    const y = isFlatData
      ? HEIGHT / 2
      : HEIGHT - PAD_B - ((n - min) / range) * plotH;
    return { x, y };
  });

  const linePoints = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const end = pts[pts.length - 1];
  const prev = pts[pts.length - 2];

  // Unit tangent along the final straight segment so the open chevron is an integral part of it
  const rawDx = end.x - prev.x;
  const rawDy = end.y - prev.y;
  const segLen = Math.hypot(rawDx, rawDy);
  const ux = segLen > 0.01 ? rawDx / segLen : 1;
  const uy = segLen > 0.01 ? rawDy / segLen : 0;

  // Backward vector rotated by ±CHEVRON_ANGLE
  const bx = -ux;
  const by = -uy;
  const cosA = Math.cos(CHEVRON_ANGLE);
  const sinA = Math.sin(CHEVRON_ANGLE);

  const arm1X = clamp(end.x + CHEVRON_LEN * (bx * cosA - by * sinA), 1.5, WIDTH - 1.5);
  const arm1Y = clamp(end.y + CHEVRON_LEN * (bx * sinA + by * cosA), 1.5, HEIGHT - 1.5);
  const arm2X = clamp(end.x + CHEVRON_LEN * (bx * cosA + by * sinA), 1.5, WIDTH - 1.5);
  const arm2Y = clamp(end.y + CHEVRON_LEN * (-bx * sinA + by * cosA), 1.5, HEIGHT - 1.5);

  const chevronPoints = `${arm1X.toFixed(1)},${arm1Y.toFixed(1)} ${end.x.toFixed(1)},${end.y.toFixed(1)} ${arm2X.toFixed(1)},${arm2Y.toFixed(1)}`;

  const statusLabel = resolvedStatus === 'favourable'
    ? 'Favourable'
    : resolvedStatus === 'unfavourable'
      ? 'Unfavourable'
      : 'Neutral';

  const ariaLabel = `${statusLabel}, ${resolvedDirection} trend across ${clean.length} periods`;

  return (
    <svg
      width={WIDTH}
      height={HEIGHT}
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      className="sac-kpi-trend-svg"
      role="img"
      aria-label={ariaLabel}
      data-trend-direction={resolvedDirection}
      data-performance-status={resolvedStatus}
    >
      <title>{ariaLabel}</title>
      <polyline
        points={linePoints}
        fill="none"
        stroke={strokeColor}
        strokeWidth={STROKE_WIDTH}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <polyline
        points={chevronPoints}
        fill="none"
        stroke={strokeColor}
        strokeWidth={STROKE_WIDTH}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
};

export default KPITrendIndicator;
