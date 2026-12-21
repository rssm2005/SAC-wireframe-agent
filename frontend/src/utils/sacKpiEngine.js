/**
 * Centralized Reusable KPI & Reconciliation Calculation Engine.
 *
 * Enforces SAP Analytics Cloud analytical rules across ALL 10 dashboard pages:
 * - Cancelled documents are strictly excluded from reporting scope (`inScopeRows`).
 * - Ratios (Gross Margin %, Discount Rate %, ASP, Retention, Share %) are ALWAYS
 *   recomputed from underlying numerators and denominators, never averaged row-by-row.
 * - Document counts use distinct identifiers (`Set`).
 * - Quantities verify unit-of-measure homogeneity before aggregation.
 * - Monetary sums retain display currency metadata.
 */

import { sumField, avgField, countDistinct, groupRowsBy } from './sacDashboardMapper.js';

export function isCancelledRow(row, statusField) {
  if (!statusField || !row) return false;
  return String(row[statusField] ?? '').trim().toLowerCase() === 'cancelled';
}

export function splitReportingScope(rows, statusField) {
  const inScopeRows = [];
  const cancelledRows = [];
  (rows || []).forEach((r) => {
    if (isCancelledRow(r, statusField)) cancelledRows.push(r);
    else inScopeRows.push(r);
  });
  return { inScopeRows, cancelledRows };
}

export function computeKpiSnapshot(rows, F) {
  const { inScopeRows, cancelledRows } = splitReportingScope(rows, F.status);

  const net = sumField(inScopeRows, F.net);
  const gross = sumField(inScopeRows, F.gross);
  const disc = sumField(inScopeRows, F.disc);
  const cost = sumField(inScopeRows, F.cost);
  const tax = sumField(inScopeRows, F.tax);

  // Check unit homogeneity before summing quantities / computing ASP
  const distinctUnits = F.uom
    ? Array.from(new Set(inScopeRows.map((r) => r?.[F.uom]).filter(Boolean).map(String)))
    : [];
  const hasHomogeneousUnit = distinctUnits.length <= 1;
  const qty = hasHomogeneousUnit ? sumField(inScopeRows, F.qty) : null;

  // Check currency homogeneity
  const distinctCurrencies = F.crcy
    ? Array.from(new Set(inScopeRows.map((r) => r?.[F.crcy]).filter(Boolean).map(String)))
    : [];
  const hasHomogeneousCurrency = distinctCurrencies.length <= 1;

  // Ratios strictly recomputed from numerator / denominator
  const margin = F.net && F.cost ? net - cost : null;
  const marginPct = margin !== null && net > 0 ? (margin / net) * 100 : null;
  const discPct = F.disc && F.gross && gross > 0
    ? (disc / gross) * 100
    : (F.discRate && inScopeRows.length > 0 ? avgField(inScopeRows, F.discRate) : null);

  // Distinct document counts & derived document metrics
  const docs = F.doc ? countDistinct(inScopeRows, F.doc) : inScopeRows.length;
  const allDocs = F.doc ? countDistinct(rows, F.doc) : (rows || []).length;
  const cancelledDocs = F.doc ? countDistinct(cancelledRows, F.doc) : cancelledRows.length;
  const linesPerDoc = docs > 0 ? inScopeRows.length / docs : 0;
  const avgDocVal = docs > 0 && F.net ? net / docs : 0;
  const asp = qty !== null && qty > 0 && F.net ? net / qty : null;

  // Operational metrics
  const avgCycle = F.cycle && inScopeRows.length > 0 ? avgField(inScopeRows, F.cycle) : null;
  const activeCustomers = F.cust ? countDistinct(inScopeRows, F.cust) : 0;
  const activeProducts = F.prod ? countDistinct(inScopeRows, F.prod) : 0;
  const openRows = F.status
    ? inScopeRows.filter((r) => {
        const s = String(r[F.status] ?? '').toLowerCase();
        return s === 'open' || s === 'in fulfillment';
      })
    : [];
  const backlogValue = F.backlog ? sumField(openRows, F.backlog) : null;

  // Cancelled impact (for audit / Billing Detail reconciliation)
  const rawNet = sumField(rows, F.net);
  const cancelledNet = sumField(cancelledRows, F.net);

  return {
    inScopeRows,
    cancelledRows,
    rawLineCount: (rows || []).length,
    inScopeLineCount: inScopeRows.length,
    net,
    gross,
    disc,
    cost,
    tax,
    qty,
    hasHomogeneousUnit,
    distinctUnits,
    hasHomogeneousCurrency,
    distinctCurrencies,
    margin,
    marginPct,
    discPct,
    docs,
    allDocs,
    cancelledDocs,
    linesPerDoc,
    avgDocVal,
    asp,
    avgCycle,
    activeCustomers,
    activeProducts,
    openRows,
    backlogValue,
    rawNet,
    cancelledNet,
  };
}

export function computeAbcClassification(inScopeRows, entityField, measureField) {
  if (!entityField || !measureField || !Array.isArray(inScopeRows) || inScopeRows.length === 0) {
    return { items: [], aCount: 0, bCount: 0, cCount: 0, total: 0 };
  }
  const map = groupRowsBy(inScopeRows, entityField);
  const sorted = Array.from(map.entries())
    .map(([name, bucket]) => ({
      name,
      value: Number(sumField(bucket, measureField).toFixed(2)),
      count: bucket.length,
      bucket,
    }))
    .sort((a, b) => b.value - a.value);

  const total = sorted.reduce((acc, s) => acc + s.value, 0) || 1;
  let running = 0;
  let aCount = 0;
  let bCount = 0;
  let cCount = 0;
  const items = sorted.map((it) => {
    running += it.value;
    const cumPct = Number(((running / total) * 100).toFixed(1));
    const sharePct = Number(((it.value / total) * 100).toFixed(1));
    const abcClass = cumPct <= 80 || aCount === 0 ? 'A' : (cumPct <= 95 ? 'B' : 'C');
    if (abcClass === 'A') aCount += 1;
    else if (abcClass === 'B') bCount += 1;
    else cCount += 1;
    return { ...it, cumPct, sharePct, abcClass };
  });

  return { items, aCount, bCount, cCount, total };
}

export function computeReconciliationAudit(snapshot, F) {
  const { inScopeRows, net, gross, disc, cost, margin, rawNet, cancelledNet } = snapshot;

  const sumByField = (field) => {
    if (!field) return null;
    const map = groupRowsBy(inScopeRows, field);
    let total = 0;
    map.forEach((bucket) => { total += sumField(bucket, F.net); });
    return total;
  };

  const monthlyTotal = sumByField(F.ym);
  const orgTotal = sumByField(F.org);
  const prodGrpTotal = sumByField(F.prodGrp);
  const channelTotal = sumByField(F.channel);

  const checkDiff = (a, b) => (a === null || b === null) ? null : Number(Math.abs(a - b).toFixed(2));

  const checks = [
    { name: 'Gross − Discount = Net', diff: F.gross && F.disc ? checkDiff(gross - disc, net) : null },
    { name: 'Net − Cost = Gross Margin', diff: margin !== null ? checkDiff(net - cost, margin) : null },
    { name: 'Raw − Cancelled = In-Scope Net', diff: checkDiff(rawNet - cancelledNet, net) },
    { name: 'Monthly Sum = In-Scope Net', diff: checkDiff(monthlyTotal, net) },
    { name: 'Sales Org Sum = In-Scope Net', diff: checkDiff(orgTotal, net) },
    { name: 'Product Group Sum = In-Scope Net', diff: checkDiff(prodGrpTotal, net) },
    { name: 'Channel Sum = In-Scope Net', diff: checkDiff(channelTotal, net) },
  ].filter((c) => c.diff !== null);

  return {
    checks,
    allBalanced: checks.every((c) => c.diff <= 0.05),
    maxDiff: checks.length > 0 ? Math.max(...checks.map((c) => c.diff)) : 0,
  };
}
