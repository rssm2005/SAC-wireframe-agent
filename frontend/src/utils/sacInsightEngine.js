/**
 * Deterministic Data-Driven Insight & Data Quality Engine.
 *
 * Computes verifiable, mathematically accurate business insights and data-quality
 * diagnostics strictly from the active filtered `inScopeRows` dataset — ZERO
 * LLM calls, ZERO fabricated claims, ZERO hard-coded numbers.
 */

import { fmtCompactCurrency, fmtSignedPercent } from './sacDashboardMapper.js';

export function buildRankingInsight(items, { entityLabel = 'Category', currency = 'USD', isPercent = false } = {}) {
  if (!Array.isArray(items) || items.length === 0) return '';
  const total = items.reduce((acc, it) => acc + (Number(it.value) || 0), 0);
  const top = items[0];
  const bot = items[items.length - 1];
  const fmt = (v) => (isPercent ? `${Number(v).toFixed(1)}%` : fmtCompactCurrency(v, currency));
  if (items.length === 1) {
    return `Only ${entityLabel.toLowerCase()} in active filter: ${top.name} (${fmt(top.value)}).`;
  }
  const topShare = !isPercent && total > 0 ? ` (${((top.value / total) * 100).toFixed(1)}% share)` : '';
  return `Top: ${top.name} at ${fmt(top.value)}${topShare} · Lowest: ${bot.name} at ${fmt(bot.value)}.`;
}

export function buildMonthlyInsight(labels, values, { currency = 'USD' } = {}) {
  if (!Array.isArray(values) || values.length === 0) return '';
  if (values.length === 1) {
    return `Single active month: ${labels[0]} (${fmtCompactCurrency(values[0], currency)}).`;
  }
  let maxIdx = 0;
  let minIdx = 0;
  let sum = 0;
  values.forEach((v, i) => {
    sum += v;
    if (v > values[maxIdx]) maxIdx = i;
    if (v < values[minIdx]) minIdx = i;
  });
  const avg = sum / values.length;
  const peakPct = avg > 0 ? ((values[maxIdx] - avg) / avg) * 100 : 0;
  return `Peak: ${labels[maxIdx]} (${fmtCompactCurrency(values[maxIdx], currency)}, ${fmtSignedPercent(peakPct)} vs avg) · Low: ${labels[minIdx]} (${fmtCompactCurrency(values[minIdx], currency)}).`;
}

export function buildMatrixInsight(matrix, { unit = '%', label = 'Cell' } = {}) {
  if (!matrix || !Array.isArray(matrix.data) || matrix.data.length === 0) return '';
  let maxCell = matrix.data[0];
  let minCell = matrix.data[0];
  matrix.data.forEach((c) => {
    if (c[2] > maxCell[2]) maxCell = c;
    if (c[2] < minCell[2]) minCell = c;
  });
  const maxDesc = `${matrix.yLabels[maxCell[1]]} × ${matrix.xLabels[maxCell[0]]}`;
  const minDesc = `${matrix.yLabels[minCell[1]]} × ${matrix.xLabels[minCell[0]]}`;
  return `Highest ${label}: ${maxDesc} (${maxCell[2].toFixed(1)}${unit}) · Lowest: ${minDesc} (${minCell[2].toFixed(1)}${unit}).`;
}

export function buildAbcInsight(abc, entityLabel = 'customer') {
  if (!abc || !Array.isArray(abc.items) || abc.items.length === 0) return '';
  const aItems = abc.items.filter((i) => i.abcClass === 'A');
  const aSum = aItems.reduce((acc, i) => acc + i.value, 0);
  const aShare = abc.total > 0 ? (aSum / abc.total) * 100 : 0;
  return `Class A (${abc.aCount} of ${abc.items.length} ${entityLabel}s) contributes ${aShare.toFixed(1)}% of net revenue · B: ${abc.bCount} · C: ${abc.cCount}.`;
}

export function computeDataQualityProfile(rawRows, snapshot, F) {
  const rows = Array.isArray(rawRows) ? rawRows : [];
  const total = rows.length;
  if (total === 0) {
    return {
      score: 100,
      status: 'Empty',
      missingCells: 0,
      duplicateKeys: 0,
      invalidQtyRows: 0,
      invalidRatioRows: 0,
      unitHomogeneous: true,
      currencyHomogeneous: true,
      cancelledExcluded: 0,
    };
  }

  const keySeen = new Set();
  let duplicateKeys = 0;
  let missingCells = 0;
  let invalidQtyRows = 0;
  let invalidRatioRows = 0;

  const checkFields = [F.net, F.gross, F.disc, F.cost, F.qty, F.date, F.org, F.cust, F.prod].filter(Boolean);

  rows.forEach((r) => {
    if (F.doc) {
      const k = F.docItem ? `${r[F.doc]}-${r[F.docItem]}` : String(r[F.doc]);
      if (keySeen.has(k)) duplicateKeys += 1;
      else keySeen.add(k);
    }
    checkFields.forEach((fn) => {
      if (r[fn] === null || r[fn] === undefined || r[fn] === '') missingCells += 1;
    });
    if (F.qty && Number(r[F.qty]) <= 0) invalidQtyRows += 1;
    if (F.discRate) {
      const dr = Number(r[F.discRate]);
      if (!Number.isFinite(dr) || dr < 0 || dr > 100) invalidRatioRows += 1;
    }
  });

  const issues = duplicateKeys + invalidQtyRows + invalidRatioRows + missingCells
    + (snapshot.hasHomogeneousUnit ? 0 : 1)
    + (snapshot.hasHomogeneousCurrency ? 0 : 1);

  return {
    score: issues === 0 ? 100 : Math.max(0, 100 - issues * 5),
    status: issues === 0 ? 'Healthy' : 'Review',
    missingCells,
    duplicateKeys,
    invalidQtyRows,
    invalidRatioRows,
    unitHomogeneous: snapshot.hasHomogeneousUnit,
    currencyHomogeneous: snapshot.hasHomogeneousCurrency,
    cancelledExcluded: snapshot.cancelledRows.length,
  };
}
