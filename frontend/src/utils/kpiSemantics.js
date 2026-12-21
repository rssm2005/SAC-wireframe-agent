/**
 * Centralized KPI Semantic Configuration, Status Resolver & Variance Formatter.
 *
 * Strictly separates TWO distinct analytical properties:
 * 1. `trendDirection`    — actual direction of movement ('increasing' | 'decreasing' | 'flat' | 'unavailable')
 * 2. `performanceStatus` — business desirability ('favourable' | 'unfavourable' | 'neutral' | 'unavailable')
 *
 * Example:
 * - Returns +6.5%: trendDirection = 'increasing' (up arrow),   performanceStatus = 'unfavourable' (red #D04452)
 * - Returns -6.5%: trendDirection = 'decreasing' (down arrow), performanceStatus = 'favourable'   (green #13865C)
 * - Revenue +6.5%: trendDirection = 'increasing' (up arrow),   performanceStatus = 'favourable'   (green #13865C)
 * - Revenue -6.5%: trendDirection = 'decreasing' (down arrow), performanceStatus = 'unfavourable' (red #D04452)
 */

export const KPI_COLORS = {
  favourable: '#16865B',
  unfavourable: '#D14352',
  neutral: '#64748B',
  unavailable: '#64748B',
};

/**
 * Central configurable semantic definitions by KPI key.
 * `direction`: 'higher_is_better' | 'lower_is_better' | 'neutral'
 * `varianceUnit`: '%' | 'pp' | 'currency' | 'days' | 'count'
 */
export const KPI_SEMANTIC_DEFINITIONS = {
  net_revenue: { label: 'Net Order Value', direction: 'higher_is_better', varianceUnit: '%', decimals: 1 },
  gross_revenue: { label: 'Gross Order Value', direction: 'higher_is_better', varianceUnit: '%', decimals: 1 },
  gross_margin: { label: 'Gross Margin', direction: 'higher_is_better', varianceUnit: '%', decimals: 1 },
  gross_margin_pct: { label: 'Gross Margin %', direction: 'higher_is_better', varianceUnit: 'pp', decimals: 1 },
  order_quantity: { label: 'Order Quantity', direction: 'higher_is_better', varianceUnit: '%', decimals: 1 },
  sales_orders: { label: 'Sales Orders', direction: 'higher_is_better', varianceUnit: '%', decimals: 1 },
  avg_order_value: { label: 'Avg Order Value', direction: 'higher_is_better', varianceUnit: '%', decimals: 1 },
  active_customers: { label: 'Active Customers', direction: 'higher_is_better', varianceUnit: '%', decimals: 1 },
  customer_retention: { label: 'Customer Retention', direction: 'higher_is_better', varianceUnit: 'pp', decimals: 1 },
  cost_of_sales: { label: 'Cost of Sales', direction: 'lower_is_better', varianceUnit: '%', decimals: 1 },
  discount_amount: { label: 'Discount Amount', direction: 'lower_is_better', varianceUnit: '%', decimals: 1 },
  discount_rate_pct: { label: 'Discount Rate %', direction: 'lower_is_better', varianceUnit: 'pp', decimals: 1 },
  returns_value: { label: 'Returns Value', direction: 'lower_is_better', varianceUnit: '%', decimals: 1 },
  returns_pct: { label: 'Returns %', direction: 'lower_is_better', varianceUnit: 'pp', decimals: 2 },
  credit_memo_pct: { label: 'Credit Memo %', direction: 'lower_is_better', varianceUnit: 'pp', decimals: 2 },
  open_backlog: { label: 'Open Backlog', direction: 'lower_is_better', varianceUnit: '%', decimals: 1 },
  fulfillment_days: { label: 'Avg Fulfillment Days', direction: 'lower_is_better', varianceUnit: 'days', decimals: 1 },
  cancelled_orders: { label: 'Cancelled Orders', direction: 'lower_is_better', varianceUnit: '%', decimals: 1 },
  tax_amount: { label: 'Tax Amount', direction: 'neutral', varianceUnit: '%', decimals: 1 },
  avg_monthly_value: { label: 'Avg Monthly Value', direction: 'neutral', varianceUnit: '%', decimals: 1 },
};

export function formatVariance(varianceValue, varianceUnit = '%', decimals = 1) {
  if (varianceValue === null || varianceValue === undefined || !Number.isFinite(Number(varianceValue))) {
    return '';
  }
  const num = Number(varianceValue);
  const sign = num > 0 ? '+' : num < 0 ? '-' : '';
  const absStr = Math.abs(num).toFixed(decimals);
  if (varianceUnit === 'pp') return `${sign}${absStr} pp`;
  if (varianceUnit === 'days') return `${sign}${absStr} d`;
  if (varianceUnit === '%') return `${sign}${absStr}%`;
  return `${sign}${absStr}`;
}

/**
 * Evaluate KPI trend direction and semantic performance status.
 *
 * Accepts either a key from KPI_SEMANTIC_DEFINITIONS or a custom definition object:
 * `{ direction: 'higher_is_better' | 'lower_is_better' | 'neutral', varianceUnit: '%' | 'pp' | 'days', decimals?: number }`
 */
export function getKPIStatus(kpiDefinition, currentValue, comparisonValue, { flatThreshold = 0.001 } = {}) {
  const def = typeof kpiDefinition === 'string'
    ? (KPI_SEMANTIC_DEFINITIONS[kpiDefinition] || { direction: 'neutral', varianceUnit: '%', decimals: 1 })
    : (kpiDefinition || { direction: 'neutral', varianceUnit: '%', decimals: 1 });

  const varianceUnit = def.varianceUnit || '%';
  const decimals = Number.isInteger(def.decimals) ? def.decimals : 1;

  const curr = Number(currentValue);
  const comp = Number(comparisonValue);

  if (
    currentValue === null || currentValue === undefined || currentValue === '' || !Number.isFinite(curr)
    || comparisonValue === null || comparisonValue === undefined || comparisonValue === '' || !Number.isFinite(comp)
  ) {
    return {
      trendDirection: 'unavailable',
      performanceStatus: 'unavailable',
      color: KPI_COLORS.unavailable,
      varianceValue: null,
      varianceUnit,
      formattedVariance: '',
    };
  }

  let varianceValue;
  if (varianceUnit === 'pp' || varianceUnit === 'days' || varianceUnit === 'currency') {
    varianceValue = curr - comp;
  } else {
    // Percentage change requires non-zero baseline
    if (comp === 0) {
      return {
        trendDirection: curr > 0 ? 'increasing' : curr < 0 ? 'decreasing' : 'flat',
        performanceStatus: 'unavailable',
        color: KPI_COLORS.unavailable,
        varianceValue: null,
        varianceUnit,
        formattedVariance: '',
      };
    }
    varianceValue = ((curr - comp) / Math.abs(comp)) * 100;
  }

  // Round check for flat / insignificant movement
  if (Math.abs(varianceValue) <= flatThreshold) {
    return {
      trendDirection: 'flat',
      performanceStatus: 'neutral',
      color: KPI_COLORS.neutral,
      varianceValue: 0,
      varianceUnit,
      formattedVariance: formatVariance(0, varianceUnit, decimals),
    };
  }

  const trendDirection = varianceValue > 0 ? 'increasing' : 'decreasing';

  let performanceStatus = 'neutral';
  if (def.direction === 'higher_is_better') {
    performanceStatus = trendDirection === 'increasing' ? 'favourable' : 'unfavourable';
  } else if (def.direction === 'lower_is_better') {
    performanceStatus = trendDirection === 'decreasing' ? 'favourable' : 'unfavourable';
  }

  return {
    trendDirection,
    performanceStatus,
    color: KPI_COLORS[performanceStatus] || KPI_COLORS.neutral,
    varianceValue,
    varianceUnit,
    formattedVariance: formatVariance(varianceValue, varianceUnit, decimals),
  };
}

/**
 * Determine robust chronological direction from an array of actual historical values
 * using OLS linear regression slope (avoids misleading direction from a single outlier).
 */
export function computeHistoricalTrendDirection(historicalValues = [], flatRatio = 0.01) {
  if (!Array.isArray(historicalValues)) return 'unavailable';
  const clean = historicalValues.map(Number).filter((n) => Number.isFinite(n));
  if (clean.length < 2) return 'unavailable';

  const n = clean.length;
  const min = Math.min(...clean);
  const max = Math.max(...clean);
  const range = max - min;
  if (range === 0) return 'flat';

  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;
  for (let i = 0; i < n; i++) {
    sumX += i;
    sumY += clean[i];
    sumXY += i * clean[i];
    sumXX += i * i;
  }
  const denom = n * sumXX - sumX * sumX;
  if (denom === 0) return 'flat';
  const slope = (n * sumXY - sumX * sumY) / denom;
  const normalizedChange = (slope * (n - 1)) / range;

  if (Math.abs(normalizedChange) < flatRatio) return 'flat';
  return slope > 0 ? 'increasing' : 'decreasing';
}
