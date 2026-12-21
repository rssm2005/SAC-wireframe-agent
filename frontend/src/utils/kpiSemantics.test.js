import test from 'node:test';
import assert from 'node:assert/strict';
import {
  KPI_COLORS,
  getKPIStatus,
  computeHistoricalTrendDirection,
} from './kpiSemantics.js';

test('1. Revenue +6.5%: favourable green, increasing (up arrow)', () => {
  const res = getKPIStatus('net_revenue', 106.5, 100);
  assert.equal(res.trendDirection, 'increasing');
  assert.equal(res.performanceStatus, 'favourable');
  assert.equal(res.color, KPI_COLORS.favourable);
  assert.equal(res.formattedVariance, '+6.5%');
});

test('2. Revenue -6.5%: unfavourable red, decreasing (down arrow)', () => {
  const res = getKPIStatus('net_revenue', 93.5, 100);
  assert.equal(res.trendDirection, 'decreasing');
  assert.equal(res.performanceStatus, 'unfavourable');
  assert.equal(res.color, KPI_COLORS.unfavourable);
  assert.equal(res.formattedVariance, '-6.5%');
});

test('3. Returns +6.5%: unfavourable red, increasing (up arrow)', () => {
  const res = getKPIStatus('returns_value', 106.5, 100);
  assert.equal(res.trendDirection, 'increasing');
  assert.equal(res.performanceStatus, 'unfavourable');
  assert.equal(res.color, KPI_COLORS.unfavourable);
  assert.equal(res.formattedVariance, '+6.5%');
});

test('4. Returns -6.5%: favourable green, decreasing (down arrow)', () => {
  const res = getKPIStatus('returns_value', 93.5, 100);
  assert.equal(res.trendDirection, 'decreasing');
  assert.equal(res.performanceStatus, 'favourable');
  assert.equal(res.color, KPI_COLORS.favourable);
  assert.equal(res.formattedVariance, '-6.5%');
});

test('5. Cost of Sales +5%: unfavourable red, increasing (up arrow)', () => {
  const res = getKPIStatus('cost_of_sales', 105, 100);
  assert.equal(res.trendDirection, 'increasing');
  assert.equal(res.performanceStatus, 'unfavourable');
  assert.equal(res.color, KPI_COLORS.unfavourable);
  assert.equal(res.formattedVariance, '+5.0%');
});

test('6. Cost of Sales -5%: favourable green, decreasing (down arrow)', () => {
  const res = getKPIStatus('cost_of_sales', 95, 100);
  assert.equal(res.trendDirection, 'decreasing');
  assert.equal(res.performanceStatus, 'favourable');
  assert.equal(res.color, KPI_COLORS.favourable);
  assert.equal(res.formattedVariance, '-5.0%');
});

test('7. Flat trend: neutral colour, flat direction', () => {
  const res = getKPIStatus('net_revenue', 100, 100);
  assert.equal(res.trendDirection, 'flat');
  assert.equal(res.performanceStatus, 'neutral');
  assert.equal(res.color, KPI_COLORS.neutral);
  assert.equal(computeHistoricalTrendDirection([50, 50, 50, 50]), 'flat');
});

test('8. Insufficient history: unavailable direction', () => {
  assert.equal(computeHistoricalTrendDirection([]), 'unavailable');
  assert.equal(computeHistoricalTrendDirection([100]), 'unavailable');
  assert.equal(computeHistoricalTrendDirection(null), 'unavailable');
});

test('9. Missing comparison baseline: unavailable variance', () => {
  const r1 = getKPIStatus('net_revenue', 100, null);
  assert.equal(r1.performanceStatus, 'unavailable');
  assert.equal(r1.varianceValue, null);
  assert.equal(r1.formattedVariance, '');

  const r2 = getKPIStatus('net_revenue', 100, 0);
  assert.equal(r2.performanceStatus, 'unavailable');
  assert.equal(r2.formattedVariance, '');
});

test('10. Percentage-point KPI: correct pp formatting and inverse semantics', () => {
  const gmUp = getKPIStatus('gross_margin_pct', 37.5, 36.5);
  assert.equal(gmUp.formattedVariance, '+1.0 pp');
  assert.equal(gmUp.performanceStatus, 'favourable');
  assert.equal(gmUp.color, KPI_COLORS.favourable);

  const retUp = getKPIStatus('returns_pct', 0.68, 0.65);
  assert.equal(retUp.formattedVariance, '+0.03 pp');
  assert.equal(retUp.performanceStatus, 'unfavourable');
  assert.equal(retUp.trendDirection, 'increasing');
  assert.equal(retUp.color, KPI_COLORS.unfavourable);

  const retDown = getKPIStatus('returns_pct', 0.62, 0.65);
  assert.equal(retDown.formattedVariance, '-0.03 pp');
  assert.equal(retDown.performanceStatus, 'favourable');
  assert.equal(retDown.trendDirection, 'decreasing');
  assert.equal(retDown.color, KPI_COLORS.favourable);
});
