/**
 * Frontend Comparative Analytics Helper (mirrors backend comparative_analytics.py).
 * Pure, safe, business-direction-aware variance formatting.
 * Never fabricates missing baselines or confuses % change with pp change.
 */

export const CMP_COLORS = {
  favorable: '#16865B',
  unfavorable: '#D14352',
  neutral: '#64748B',
};

const LOWER_IS_BETTER = [
  'cost', 'expense', 'return', 'refund', 'cancel', 'discount',
  'delay', 'overdue', 'cycle', 'lead time', 'leadtime', 'backlog', 'defect', 'loss',
];
const HIGHER_IS_BETTER = [
  'revenue', 'netamount', 'grossamount', 'sales', 'profit', 'margin',
  'quantity', 'billed', 'retention', 'attainment', 'conversion', 'value', 'order',
];

export function inferMetricDirection(metricName = '') {
  const txt = String(metricName).toLowerCase();
  if (LOWER_IS_BETTER.some((k) => txt.includes(k))) return 'lower_is_better';
  if (HIGHER_IS_BETTER.some((k) => txt.includes(k))) return 'higher_is_better';
  return 'neutral';
}

export function evaluateComparison(metricName, actual, baseline, { isPercentage = false, neutralThreshold = 0.05 } = {}) {
  const direction = inferMetricDirection(metricName);
  if (actual === null || actual === undefined || baseline === null || baseline === undefined || !Number.isFinite(actual) || !Number.isFinite(baseline)) {
    return { status: 'unavailable', color: null, label: '', hasComparison: false, delta: null, direction };
  }
  if (!isPercentage && baseline === 0) {
    return { status: 'unavailable', color: null, label: '', hasComparison: false, delta: null, direction };
  }

  const delta = isPercentage
    ? Number((actual - baseline).toFixed(1))
    : Number((((actual - baseline) / Math.abs(baseline)) * 100).toFixed(1));
  const sign = delta > 0 ? '+' : '';
  const label = isPercentage ? `${sign}${delta.toFixed(1)} pp` : `${sign}${delta.toFixed(1)}%`;

  let status = 'neutral';
  let color = CMP_COLORS.neutral;
  if (Math.abs(delta) >= neutralThreshold) {
    if (direction === 'higher_is_better') {
      status = delta > 0 ? 'favorable' : 'unfavorable';
    } else if (direction === 'lower_is_better') {
      status = delta < 0 ? 'favorable' : 'unfavorable';
    }
    color = CMP_COLORS[status] || CMP_COLORS.neutral;
  }

  return { status, color, label, hasComparison: true, delta, direction };
}
