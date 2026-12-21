/**
 * Semantic Field Resolver & Aggregation Engine for the 10-Page SAC Dashboard.
 *
 * Dynamically discovers roles, measures, dimensions, and filter slots from
 * the backend-generated `classifiedModel` metadata and `kpiResponse` — never
 * hardcoding a specific model schema or fabricating unavailable metrics.
 */

export const SAC_THEME = {
  midnightNavy: '#0B2545',
  navy: '#12345A',
  primary: '#1769C2',
  blue: '#1769C2',
  secondaryBlue: '#2589E8',
  lightBlue: '#8DBCE8',
  paleBlue: '#EAF3FC',
  paleBg: '#F4F8FD',
  targetLine: '#12345A',
  bg: '#F4F8FD',
  card: '#FFFFFF',
  border: '#DCE6F1',
  hoverBorder: '#1769C2',
  text: '#172B45',
  muted: '#64748B',
  positive: '#16865B',
  negative: '#D14352',
  warning: '#D99A32',
  neutral: '#64748B',
  series: ['#1769C2', '#8DBCE8', '#12345A', '#2589E8', '#A8D5F2', '#5B83B4'],
};

export const SAC_DASHBOARD_PAGES = [
  { id: 'executive', navLabel: 'Executive', title: 'Executive Sales Overview', pageNum: 1 },
  { id: 'trend', navLabel: 'Trend', title: 'Sales Trend & Seasonality', pageNum: 2 },
  { id: 'sales_area', navLabel: 'Sales Area', title: 'Sales Area Performance', pageNum: 3 },
  { id: 'sales_team', navLabel: 'Sales Team', title: 'Sales Team Performance', pageNum: 4 },
  { id: 'customers', navLabel: 'Customers', title: 'Customer Performance', pageNum: 5 },
  { id: 'retention', navLabel: 'Retention', title: 'Customer Acquisition & Retention', pageNum: 6 },
  { id: 'products', navLabel: 'Products', title: 'Product Performance', pageNum: 7 },
  { id: 'margin', navLabel: 'Margin', title: 'Profitability & Margin', pageNum: 8 },
  { id: 'returns_target', navLabel: 'Returns & Target', title: 'Returns, Credit Memos & Target', pageNum: 9 },
  { id: 'billing_detail', navLabel: 'Billing Detail', title: 'Billing Detail & Reconciliation', pageNum: 10 },
];

// Helper: search classified fields by category / role / annotation / label tokens (semantic matching, never exact hardcoded field IDs)
const fieldText = (f) => `${f.label || ''} ${f.description || ''} ${f.annotations?.['Common.SemanticObject'] || ''}`.toLowerCase();

const findField = (fields, predicate) => fields.find((f) => !f.is_hidden && predicate(f)) || null;

export function resolveModelSemantics(classifiedModel, kpiResponse) {
  const fields = classifiedModel?.fields || [];
  const measures = fields.filter((f) => f.role === 'measure' && !f.is_hidden);
  const dims = fields.filter((f) => f.role !== 'measure' && !f.is_hidden);

  const byText = (list, keywords, extra = () => true) =>
    // Priority 1: match primary label or SemanticObject (prevents description phrases like "after discounts and before taxes" from shadowing the actual Discount/Tax measure)
    findField(list, (f) => {
      const primary = `${f.label || ''} ${f.annotations?.['Common.SemanticObject'] || ''}`.toLowerCase();
      return extra(f) && keywords.some((kw) => primary.includes(kw));
    }) ||
    // Priority 2: fallback to full description text
    findField(list, (f) => {
      const txt = fieldText(f);
      return extra(f) && keywords.some((kw) => txt.includes(kw));
    });

  // Measures resolved strictly from metadata & semantic classifications
  const netRevenue =
    byText(measures, ['net value', 'net order value', 'net billed value', 'net spend value', 'net revenue', 'net sales'], (f) => f.semantic_type === 'currency') ||
    measures.find((f) => f.semantic_type === 'currency' && f.additivity === 'additive') ||
    null;

  const grossRevenue = byText(measures, ['gross value', 'gross order value', 'gross billed value', 'gross sales', 'list value'], (f) => f.semantic_type === 'currency');
  const discountAmount = byText(measures, ['discount'], (f) => f.semantic_type === 'currency');
  const costAmount = byText(measures, ['cost of goods', 'cost amount', 'cost of sales', 'cogs'], (f) => f.semantic_type === 'currency');
  const taxAmount = byText(measures, ['tax'], (f) => f.semantic_type === 'currency');
  const backlogValue = measures.find((f) => f.additivity === 'semi_additive' && f.semantic_type === 'currency') || null;
  const orderQuantity = measures.find((f) => f.semantic_type === 'quantity') || null;
  const discountRate = byText(measures, ['discount rate', 'discount %'], (f) => f.semantic_type === 'ratio');
  const marginPctMeasure = byText(measures, ['gross margin %', 'margin %', 'margin rate'], (f) => f.semantic_type === 'ratio');
  const cycleDays = measures.find((f) => f.semantic_type === 'duration') || null;
  const docCountMeasure = measures.find((f) => f.semantic_type === 'count') || null;
  const returnsMeasure = byText(measures, ['return value', 'returns value', 'returns amount']);
  const creditMemoMeasure = byText(measures, ['credit memo']);
  const targetMeasure = byText(measures, ['target', 'plan', 'quota', 'budget'], (f) => f.semantic_type === 'currency');
  const pyMeasure = byText(measures, ['previous year', 'prior year', 'py ']);

  // Dimensions resolved by metadata role, semantic category, and annotations
  const dateDim = dims.find((f) => f.role === 'time' && (f.data_type === 'date' || f.annotations?.['Common.IsCalendarDate'])) || null;
  const yearMonthDim = dims.find((f) => f.role === 'time' && (f.annotations?.['Common.IsCalendarYearMonth'] || String(f.annotations?.['sap:semantics'] || '').toLowerCase() === 'yearmonth')) || dims.find((f) => f.role === 'time') || null;
  const quarterDim = dims.find((f) => f.role === 'time' && (f.annotations?.['Common.IsFiscalQuarter'] || fieldText(f).includes('quarter'))) || null;
  const yearDim = dims.find((f) => f.role === 'time' && (f.annotations?.['Common.IsCalendarYear'] || (fieldText(f).includes('calendar year') && !fieldText(f).includes('month')))) || null;

  const companyDim = byText(dims, ['legal accounting', 'company code'], (f) => f.dimension_category === 'organization');
  const salesOrgDim = byText(dims, ['organizational unit', 'sales organization', 'sales org'], (f) => f.dimension_category === 'organization');
  const channelDim = byText(dims, ['channel'], (f) => f.dimension_category === 'organization');
  const divisionDim = byText(dims, ['division'], (f) => f.dimension_category === 'organization');
  const salesOfficeDim = byText(dims, ['sales office']);
  const salesGroupDim = byText(dims, ['sales group']);
  const salesEmpDim = byText(dims, ['sales employee', 'sales rep', 'account executive']);
  const plantDim = byText(dims, ['plant', 'warehouse']);

  const customerDim = byText(dims, ['sold-to', 'payer', 'supplier', 'customer'], (f) => f.dimension_category === 'partner' && !fieldText(f).includes('segment') && !fieldText(f).includes('group'));
  const customerGroupDim = byText(dims, ['segment', 'group', 'tier'], (f) => f.dimension_category === 'partner');
  const countryDim = byText(dims, ['country'], (f) => f.dimension_category === 'geography' || f.annotations?.['Semantics.address.country']);
  const regionDim = byText(dims, ['region', 'territory'], (f) => f.dimension_category === 'geography' || f.annotations?.['Semantics.address.region']);

  const productDim = byText(dims, ['material or sku', 'product', 'material'], (f) => f.dimension_category === 'product' && !fieldText(f).includes('group') && !fieldText(f).includes('category') && !fieldText(f).includes('hierarchy'));
  const productGroupDim = byText(dims, ['product line', 'category', 'group'], (f) => f.dimension_category === 'product');
  const productHierDim = byText(dims, ['hierarchy'], (f) => f.dimension_category === 'product' || f.role === 'hierarchy');

  const docNumDim = dims.find((f) => f.dimension_category === 'document' && !fieldText(f).includes('item')) || null;
  const docItemDim = dims.find((f) => f.dimension_category === 'document' && fieldText(f).includes('item')) || null;
  const billingTypeDim = byText(dims, ['billing type', 'document type']);
  const statusDim = dims.find((f) => f.dimension_category === 'status') || null;
  const currencyDim = dims.find((f) => f.annotations?.['Common.IsCurrency'] || String(f.annotations?.['sap:semantics'] || '').toLowerCase() === 'currency-code') || null;
  const unitDim = dims.find((f) => f.annotations?.['Common.IsUnit'] || String(f.annotations?.['sap:semantics'] || '').toLowerCase() === 'unit-of-measure') || null;

  return {
    fields,
    measures,
    dims,
    kpis: kpiResponse?.kpis || [],
    m: {
      netRevenue,
      grossRevenue,
      discountAmount,
      costAmount,
      taxAmount,
      backlogValue,
      orderQuantity,
      discountRate,
      marginPctMeasure,
      cycleDays,
      docCountMeasure,
      returnsMeasure,
      creditMemoMeasure,
      targetMeasure,
      pyMeasure,
    },
    d: {
      dateDim,
      yearMonthDim,
      quarterDim,
      yearDim,
      companyDim,
      salesOrgDim,
      channelDim,
      divisionDim,
      salesOfficeDim,
      salesGroupDim,
      salesEmpDim,
      plantDim,
      customerDim,
      customerGroupDim,
      countryDim,
      regionDim,
      productDim,
      productGroupDim,
      productHierDim,
      docNumDim,
      docItemDim,
      billingTypeDim,
      statusDim,
      currencyDim,
      unitDim,
    },
  };
}

// Build the compact 2-row SAC enterprise filter bar slots matching Slides 7–16.
// Slots bound to discovered model metadata are interactive; missing dimensions show honest N/A state.
export function buildGlobalFilterSlots(sem, rows) {
  const { d } = sem;
  const deriveOptions = (fieldObj, transform) => {
    if (!fieldObj || !Array.isArray(rows) || rows.length === 0) return [];
    const vals = new Set();
    rows.forEach((r) => {
      const raw = r?.[fieldObj.technical_name];
      if (raw !== null && raw !== undefined && raw !== '') {
        vals.add(transform ? transform(raw) : String(raw));
      }
    });
    return Array.from(vals).sort();
  };

  const slots = [
    // Row 1
    {
      id: 'year',
      label: 'Year',
      field: d.yearDim?.technical_name || d.yearMonthDim?.technical_name || d.dateDim?.technical_name || null,
      mode: d.yearDim ? 'exact' : 'prefix4',
      options: d.yearDim
        ? deriveOptions(d.yearDim)
        : deriveOptions(d.yearMonthDim || d.dateDim, (v) => String(v).slice(0, 4)),
    },
    { id: 'month', label: 'Month', field: d.yearMonthDim?.technical_name || null, mode: 'exact', options: deriveOptions(d.yearMonthDim) },
    { id: 'company', label: 'Company Code', field: d.companyDim?.technical_name || null, mode: 'exact', options: deriveOptions(d.companyDim) },
    { id: 'sales_org', label: 'Sales Org.', field: d.salesOrgDim?.technical_name || null, mode: 'exact', options: deriveOptions(d.salesOrgDim) },
    { id: 'channel', label: 'Distr. Channel', field: d.channelDim?.technical_name || null, mode: 'exact', options: deriveOptions(d.channelDim) },
    { id: 'division', label: 'Division', field: d.divisionDim?.technical_name || null, mode: 'exact', options: deriveOptions(d.divisionDim) },
    { id: 'sales_office', label: 'Sales Office', field: d.salesOfficeDim?.technical_name || null, mode: 'exact', options: deriveOptions(d.salesOfficeDim) },
    { id: 'sales_group', label: 'Sales Group', field: d.salesGroupDim?.technical_name || null, mode: 'exact', options: deriveOptions(d.salesGroupDim) },
    { id: 'sales_emp', label: 'Sales Employee', field: d.salesEmpDim?.technical_name || null, mode: 'exact', options: deriveOptions(d.salesEmpDim) },
    // Row 2
    { id: 'customer', label: 'Customer', field: d.customerDim?.technical_name || null, mode: 'exact', options: deriveOptions(d.customerDim) },
    { id: 'cust_group', label: 'Customer Group', field: d.customerGroupDim?.technical_name || null, mode: 'exact', options: deriveOptions(d.customerGroupDim) },
    { id: 'country', label: 'Country/Region', field: (d.countryDim || d.regionDim)?.technical_name || null, mode: 'exact', options: deriveOptions(d.countryDim || d.regionDim) },
    { id: 'material', label: 'Material', field: d.productDim?.technical_name || null, mode: 'exact', options: deriveOptions(d.productDim) },
    { id: 'mat_group', label: 'Material Group', field: d.productGroupDim?.technical_name || null, mode: 'exact', options: deriveOptions(d.productGroupDim) },
    { id: 'prod_hier', label: 'Product Hier.', field: d.productHierDim?.technical_name || null, mode: 'exact', options: deriveOptions(d.productHierDim) },
    { id: 'billing_type', label: 'Billing Type', field: d.billingTypeDim?.technical_name || d.statusDim?.technical_name || null, mode: 'exact', options: deriveOptions(d.billingTypeDim || d.statusDim), altLabel: !d.billingTypeDim && d.statusDim ? d.statusDim.label : null },
    { id: 'plant', label: 'Plant', field: d.plantDim?.technical_name || null, mode: 'exact', options: deriveOptions(d.plantDim) },
    { id: 'currency', label: 'Currency', field: d.currencyDim?.technical_name || null, mode: 'exact', options: deriveOptions(d.currencyDim) },
  ];

  return slots;
}

export function applyGlobalFilters(rows, slots, activeFilters) {
  if (!Array.isArray(rows) || rows.length === 0) return [];
  const entries = Object.entries(activeFilters || {}).filter(([, val]) => {
    if (Array.isArray(val)) return val.length > 0;
    return val && val !== 'ALL';
  });
  if (entries.length === 0) return rows;

  const slotMap = Object.fromEntries(slots.map((s) => [s.id, s]));
  return rows.filter((row) =>
    entries.every(([slotId, val]) => {
      const slot = slotMap[slotId];
      if (!slot || !slot.field) return true;
      const cell = row?.[slot.field];
      if (cell === null || cell === undefined) return false;
      const cellStr = slot.mode === 'prefix4' ? String(cell).slice(0, 4) : String(cell);
      if (Array.isArray(val)) return val.includes(cellStr);
      return cellStr === String(val);
    })
  );
}

// Numeric aggregation utilities
export function sumField(rows, field) {
  if (!field || !Array.isArray(rows)) return 0;
  return rows.reduce((acc, r) => acc + (Number(r?.[field]) || 0), 0);
}

export function avgField(rows, field) {
  if (!field || !Array.isArray(rows) || rows.length === 0) return 0;
  const nums = rows.map((r) => Number(r?.[field])).filter((n) => Number.isFinite(n));
  return nums.length === 0 ? 0 : nums.reduce((a, b) => a + b, 0) / nums.length;
}

export function countDistinct(rows, field) {
  if (!field || !Array.isArray(rows)) return 0;
  return new Set(rows.map((r) => r?.[field]).filter((v) => v !== null && v !== undefined && v !== '')).size;
}

export function groupRowsBy(rows, field) {
  const map = new Map();
  (rows || []).forEach((r) => {
    const key = String(r?.[field] ?? 'N/A');
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(r);
  });
  return map;
}

export function detectCurrency(rows, sem) {
  const f = sem.d.currencyDim?.technical_name || sem.m.netRevenue?.currency_field;
  if (f && rows && rows.length > 0 && rows[0][f]) return String(rows[0][f]);
  return 'USD';
}

export function detectUnit(rows, sem) {
  const f = sem.d.unitDim?.technical_name || sem.m.orderQuantity?.unit_field;
  if (f && rows && rows.length > 0 && rows[0][f]) return String(rows[0][f]);
  return 'EA';
}

export function fmtCompactCurrency(val, currency = 'USD', includeSymbol = false) {
  const num = Number(val) || 0;
  const abs = Math.abs(num);
  const sym = includeSymbol ? (currency === 'EUR' ? '€' : currency === 'GBP' ? '£' : '$') : '';
  const sign = num < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}${sym}${(abs / 1_000_000).toFixed(2)} M`;
  if (abs >= 1_000) return `${sign}${sym}${(abs / 1_000).toFixed(1)} K`;
  return `${sign}${sym}${abs.toFixed(0)}`;
}

export function fmtNumber(val, decimals = 0) {
  const num = Number(val) || 0;
  return num.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

export function fmtMonthShort(ym) {
  const m = String(ym || '').match(/^(\d{4})-(\d{2})$/);
  if (!m) return String(ym || '');
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const idx = parseInt(m[2], 10) - 1;
  return names[idx] ? `${names[idx]} ${m[1].slice(2)}` : ym;
}

/**
 * Signed variance formatting helpers — ALWAYS preserve explicit '+' and '-' signs
 * for client-presentation-grade SAP Analytics Cloud KPI comparisons.
 */
export function fmtSignedPercent(val, decimals = 1) {
  const num = Number(val);
  if (!Number.isFinite(num)) return '0.0%';
  const sign = num > 0 ? '+' : num < 0 ? '-' : '';
  return `${sign}${Math.abs(num).toFixed(decimals)}%`;
}

export function fmtSignedPP(val, decimals = 1) {
  const num = Number(val);
  if (!Number.isFinite(num)) return '0.0 pp';
  const sign = num > 0 ? '+' : num < 0 ? '-' : '';
  return `${sign}${Math.abs(num).toFixed(decimals)} pp`;
}

export function fmtSignedCompactCurrency(val, currency = 'USD', includeUnit = true) {
  const num = Number(val);
  if (!Number.isFinite(num)) return includeUnit ? `0 ${currency}` : '0';
  const sign = num > 0 ? '+' : num < 0 ? '-' : '';
  const abs = Math.abs(num);
  let body;
  if (abs >= 1_000_000) body = `${(abs / 1_000_000).toFixed(2)} M`;
  else if (abs >= 1_000) body = `${(abs / 1_000).toFixed(1)} K`;
  else body = abs.toFixed(0);
  return includeUnit ? `${sign}${body} ${currency}` : `${sign}${body}`;
}

export function fmtSignedNumber(val, decimals = 1, suffix = '') {
  const num = Number(val);
  if (!Number.isFinite(num)) return `0${suffix}`;
  const sign = num > 0 ? '+' : num < 0 ? '-' : '';
  return `${sign}${Math.abs(num).toFixed(decimals)}${suffix}`;
}

import { KPI_COLORS, getKPIStatus } from './kpiSemantics.js';

export const KPI_STATUS_COLORS = {
  positive: KPI_COLORS.favourable,
  negative: KPI_COLORS.unfavourable,
  neutral: KPI_COLORS.neutral,
};

/**
 * Legacy-compatible KPI performance-status wrapper delegating to the
 * single source of truth `getKPIStatus` in `kpiSemantics.js`.
 * Strictly separates `trendDirection` (actual movement) from
 * `performanceStatus` (business desirability).
 */
export function resolveKpiPerformanceStatus(deltaVal, favorableWhen = 'higher', threshold = 0.001) {
  const direction = favorableWhen === 'lower'
    ? 'lower_is_better'
    : favorableWhen === 'unknown'
      ? 'neutral'
      : 'higher_is_better';

  const status = getKPIStatus(
    { direction, varianceUnit: 'pp', decimals: 1 },
    deltaVal,
    0,
    { flatThreshold: threshold },
  );

  const tone = status.performanceStatus === 'favourable'
    ? 'positive'
    : status.performanceStatus === 'unfavourable'
      ? 'negative'
      : 'neutral';

  const arrowDir = status.trendDirection === 'increasing'
    ? 'up'
    : status.trendDirection === 'decreasing'
      ? 'down'
      : 'flat';

  return {
    tone,
    color: status.color,
    direction: arrowDir,
    trendDirection: status.trendDirection,
    performanceStatus: status.performanceStatus,
  };
}

/**
 * Convenience wrapper returning the tone token ('positive' | 'negative' | 'neutral').
 */
export function semanticTone(deltaVal, favorableWhen = 'higher', threshold = 0.001) {
  return resolveKpiPerformanceStatus(deltaVal, favorableWhen, threshold).tone;
}

