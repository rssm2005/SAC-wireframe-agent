import { useMemo, useState } from 'react';
import ReactECharts from 'echarts-for-react';
import {
  SAC_DASHBOARD_PAGES,
  SAC_THEME,
  resolveModelSemantics,
  buildGlobalFilterSlots,
  applyGlobalFilters,
  sumField,
  avgField,
  countDistinct,
  groupRowsBy,
  detectCurrency,
  detectUnit,
  fmtCompactCurrency,
  fmtNumber,
  fmtMonthShort,
  fmtSignedPercent,
  fmtSignedCompactCurrency,
} from '../../utils/sacDashboardMapper';
import {
  getKPIStatus,
  computeHistoricalTrendDirection,
} from '../../utils/kpiSemantics';
import {
  computeKpiSnapshot,
  computeAbcClassification,
  computeReconciliationAudit,
} from '../../utils/sacKpiEngine';
import {
  buildRankingInsight,
  buildMonthlyInsight,
  buildMatrixInsight,
  buildAbcInsight,
  computeDataQualityProfile,
} from '../../utils/sacInsightEngine';
import { Lightbulb } from 'lucide-react';
import {
  buildColumnOption,
  buildLineOption,
  buildComboOption,
  buildHorizontalBarOption,
  buildStacked100BarOption,
  buildDonutOption,
  buildWaterfallOption,
  buildParetoOption,
} from './sacChartOptions';
import DashboardHeader from './DashboardHeader';
import DashboardNavigation from './DashboardNavigation';
import GlobalFilterBar from './GlobalFilterBar';
import KPIGrid from './KPIGrid';
import KPICard from './KPICard';
import DashboardSection from './DashboardSection';
import ChartCard from './ChartCard';
import AnalyticalTable from './AnalyticalTable';
import Heatmap from './Heatmap';
import DashboardFooter from './DashboardFooter';
import BlueprintSidebar from '../BlueprintSidebar';
import BlueprintViewer from '../cds/BlueprintViewer';

const SacSalesDashboard = ({
  classifiedModel,
  previewData,
  kpiResponse,
  wireframeData,
  onBackToWorkflow,
  onExportJson,
}) => {
  const [activePageId, setActivePageId] = useState('executive');
  const [activeFilters, setActiveFilters] = useState({});
  const [showBlueprint, setShowBlueprint] = useState(false);
  const [custTopN, setCustTopN] = useState(10);
  const [prodTopN, setProdTopN] = useState(10);

  const sem = useMemo(() => resolveModelSemantics(classifiedModel, kpiResponse), [classifiedModel, kpiResponse]);
  const allRows = useMemo(() => previewData?.rows || [], [previewData]);
  const filterSlots = useMemo(() => buildGlobalFilterSlots(sem, allRows), [sem, allRows]);
  const rows = useMemo(() => applyGlobalFilters(allRows, filterSlots, activeFilters), [allRows, filterSlots, activeFilters]);

  const currency = useMemo(() => detectCurrency(rows.length ? rows : allRows, sem), [rows, allRows, sem]);
  const unit = useMemo(() => detectUnit(rows.length ? rows : allRows, sem), [rows, allRows, sem]);

  const updatedLabel = useMemo(() => {
    const now = new Date();
    return `Simulated • ${now.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' })}, ${now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`;
  }, []);

  const activePage = SAC_DASHBOARD_PAGES.find((p) => p.id === activePageId) || SAC_DASHBOARD_PAGES[0];

  const handleSetFilter = (slotId, val) => setActiveFilters((prev) => ({ ...prev, [slotId]: val }));
  const toggleFilter = (slotId, val) =>
    setActiveFilters((prev) => ({ ...prev, [slotId]: prev[slotId] === val ? 'ALL' : val }));
  const handleClearFilters = () => setActiveFilters({});

  // Core metadata-resolved field names (memoized for stable hook deps)
  const F = useMemo(() => ({
    net: sem.m.netRevenue?.technical_name,
    gross: sem.m.grossRevenue?.technical_name,
    disc: sem.m.discountAmount?.technical_name,
    cost: sem.m.costAmount?.technical_name,
    tax: sem.m.taxAmount?.technical_name,
    backlog: sem.m.backlogValue?.technical_name,
    qty: sem.m.orderQuantity?.technical_name,
    discRate: sem.m.discountRate?.technical_name,
    cycle: sem.m.cycleDays?.technical_name,
    ym: sem.d.yearMonthDim?.technical_name,
    qtr: sem.d.quarterDim?.technical_name,
    date: sem.d.dateDim?.technical_name,
    org: sem.d.salesOrgDim?.technical_name,
    channel: sem.d.channelDim?.technical_name,
    division: sem.d.divisionDim?.technical_name,
    office: sem.d.salesOfficeDim?.technical_name,
    group: sem.d.salesGroupDim?.technical_name,
    emp: sem.d.salesEmpDim?.technical_name,
    cust: sem.d.customerDim?.technical_name,
    custGrp: sem.d.customerGroupDim?.technical_name,
    country: sem.d.countryDim?.technical_name,
    region: sem.d.regionDim?.technical_name,
    prod: sem.d.productDim?.technical_name,
    prodGrp: sem.d.productGroupDim?.technical_name,
    doc: sem.d.docNumDim?.technical_name,
    docItem: sem.d.docItemDim?.technical_name,
    status: sem.d.statusDim?.technical_name,
    billType: sem.d.billingTypeDim?.technical_name,
    uom: sem.d.unitDim?.technical_name,
    crcy: sem.d.currencyDim?.technical_name,
  }), [sem]);

  // Centralized reusable KPI snapshot (strictly excludes Cancelled from reporting scope)
  const snapshot = useMemo(() => computeKpiSnapshot(rows, F), [rows, F]);
  const scopeRows = snapshot.inScopeRows;
  const reconAudit = useMemo(() => computeReconciliationAudit(snapshot, F), [snapshot, F]);
  const qualityProfile = useMemo(() => computeDataQualityProfile(rows, snapshot, F), [rows, snapshot, F]);

  const totals = useMemo(() => ({
    net: snapshot.net,
    gross: snapshot.gross,
    disc: snapshot.disc,
    cost: snapshot.cost,
    tax: snapshot.tax,
    qty: snapshot.qty ?? 0,
    docs: snapshot.docs,
    margin: snapshot.margin,
    marginPct: snapshot.marginPct,
    discPct: snapshot.discPct,
    avgDocVal: snapshot.avgDocVal,
    avgCycle: snapshot.avgCycle,
    activeCustomers: snapshot.activeCustomers,
    activeProducts: snapshot.activeProducts,
    openRows: snapshot.openRows,
    cancelledRows: snapshot.cancelledRows,
    backlogLatest: snapshot.backlogValue,
  }), [snapshot]);

  // Sorted monthly series (computed strictly from in-scope non-cancelled rows)
  const monthly = useMemo(() => {
    if (!F.ym || scopeRows.length === 0) return { labels: [], keys: [], net: [], gross: [], qty: [], discPct: [], marginPct: [], cumNet: [], count: [], aov: [], cycle: [], activeCust: [], marginAbs: [], discAbs: [], costAbs: [], taxAbs: [], backlog: [] };
    const map = groupRowsBy(scopeRows, F.ym);
    const keys = Array.from(map.keys()).sort();
    let cum = 0;
    const net = [];
    const gross = [];
    const qty = [];
    const cumNet = [];
    const discPct = [];
    const marginPct = [];
    const count = [];
    const aov = [];
    const cycle = [];
    const activeCust = [];
    const marginAbs = [];
    const discAbs = [];
    const costAbs = [];
    const taxAbs = [];
    const backlog = [];
    keys.forEach((k) => {
      const bucket = map.get(k);
      const n = sumField(bucket, F.net);
      const c = sumField(bucket, F.cost);
      const g = sumField(bucket, F.gross);
      const d = sumField(bucket, F.disc);
      const t = sumField(bucket, F.tax);
      const q = sumField(bucket, F.qty);
      const ord = F.doc ? countDistinct(bucket, F.doc) : bucket.length;
      const openBucket = F.status ? bucket.filter((r) => {
        const s = String(r[F.status] ?? '').toLowerCase();
        return s === 'open' || s === 'in fulfillment';
      }) : [];
      cum += n;
      net.push(Number(n.toFixed(2)));
      gross.push(Number(g.toFixed(2)));
      qty.push(Number(q.toFixed(2)));
      cumNet.push(Number(cum.toFixed(2)));
      discPct.push(g > 0 ? Number(((d / g) * 100).toFixed(1)) : Number(avgField(bucket, F.discRate).toFixed(1)));
      marginPct.push(n > 0 && F.cost ? Number((((n - c) / n) * 100).toFixed(1)) : 0);
      count.push(ord);
      aov.push(ord > 0 ? Number((n / ord).toFixed(2)) : 0);
      cycle.push(F.cycle ? Number(avgField(bucket, F.cycle).toFixed(1)) : 0);
      activeCust.push(F.cust ? countDistinct(bucket, F.cust) : 0);
      marginAbs.push(Number((n - c).toFixed(2)));
      discAbs.push(Number(d.toFixed(2)));
      costAbs.push(Number(c.toFixed(2)));
      taxAbs.push(Number(t.toFixed(2)));
      backlog.push(F.backlog ? Number(sumField(openBucket, F.backlog).toFixed(2)) : 0);
    });
    return { labels: keys.map(fmtMonthShort), keys, net, gross, qty, discPct, marginPct, cumNet, count, aov, cycle, activeCust, marginAbs, discAbs, costAbs, taxAbs, backlog };
  }, [scopeRows, F.ym, F.net, F.cost, F.gross, F.disc, F.tax, F.qty, F.discRate, F.doc, F.cycle, F.cust, F.status, F.backlog]);

  // Helper to build sorted grouped totals from in-scope reporting rows
  const aggregateBy = (field, measureField, agg = 'sum', sourceRows = scopeRows) => {
    if (!field || !measureField) return [];
    const map = groupRowsBy(sourceRows, field);
    return Array.from(map.entries())
      .map(([name, bucket]) => ({
        name,
        value: Number((agg === 'avg' ? avgField(bucket, measureField) : sumField(bucket, measureField)).toFixed(2)),
        count: bucket.length,
        bucket,
      }))
      .sort((a, b) => b.value - a.value);
  };

  // Helper for matrix heatmap data from in-scope reporting rows
  const buildMatrix = (rowField, colField, metricFn) => {
    if (!rowField || !colField || scopeRows.length === 0) return { xLabels: [], yLabels: [], data: [] };
    const yLabels = Array.from(new Set(scopeRows.map((r) => String(r[rowField] ?? 'N/A')))).sort();
    const xLabels = Array.from(new Set(scopeRows.map((r) => String(r[colField] ?? 'N/A')))).sort();
    const data = [];
    yLabels.forEach((yv, yi) => {
      xLabels.forEach((xv, xi) => {
        const bucket = scopeRows.filter((r) => String(r[rowField] ?? 'N/A') === yv && String(r[colField] ?? 'N/A') === xv);
        if (bucket.length > 0) {
          data.push([xi, yi, Number(metricFn(bucket).toFixed(1))]);
        }
      });
    });
    return { xLabels, yLabels, data };
  };

  const renderTopNSwitch = (current, setter) => (
    <div className="sac-topn-group" role="group" aria-label="Top N selector">
      {[5, 10, 0].map((n) => (
        <button
          key={n}
          type="button"
          className={`sac-topn-btn ${current === n ? 'active' : ''}`}
          onClick={() => setter(n)}
        >
          {n === 0 ? 'All' : `Top ${n}`}
        </button>
      ))}
    </div>
  );

  // Real period-over-period variances computed strictly from filtered simulated rows
  // (Latest month vs monthly average — honestly labeled, never pretending to be PY 2025)
  const variances = useMemo(() => {
    const mLen = monthly.keys.length;
    if (mLen < 2) {
      return {
        hasTrend: false,
        avgMonthlyNet: totals.net,
        avgMonthlyQty: totals.qty,
        avgMonthlyOrders: totals.docs,
        avgMonthlyCost: totals.cost,
        avgMonthlyDiscAbs: totals.disc,
        netStatus: getKPIStatus('net_revenue', null, null),
        qtyStatus: getKPIStatus('order_quantity', null, null),
        ordStatus: getKPIStatus('sales_orders', null, null),
        gmPctStatus: getKPIStatus('gross_margin_pct', null, null),
        discRateStatus: getKPIStatus('discount_rate_pct', null, null),
        aovStatus: getKPIStatus('avg_order_value', null, null),
        costStatus: getKPIStatus('cost_of_sales', null, null),
        discAbsStatus: getKPIStatus('discount_amount', null, null),
        cycleStatus: getKPIStatus('fulfillment_days', null, null),
        latestVsAvgNetAbs: null,
      };
    }
    const avgMonthlyNet = monthly.net.reduce((a, b) => a + b, 0) / mLen;
    const avgMonthlyQty = monthly.qty.reduce((a, b) => a + b, 0) / mLen;
    const avgMonthlyOrders = monthly.count.reduce((a, b) => a + b, 0) / mLen;
    const avgMonthlyCost = monthly.costAbs.reduce((a, b) => a + b, 0) / mLen;
    const avgMonthlyDiscAbs = monthly.discAbs.reduce((a, b) => a + b, 0) / mLen;
    const lastIdx = mLen - 1;
    const lastNet = monthly.net[lastIdx];
    const lastQty = monthly.qty[lastIdx];
    const lastOrd = monthly.count[lastIdx];
    const lastGm = monthly.marginPct[lastIdx];
    const lastDisc = monthly.discPct[lastIdx];
    const lastCost = monthly.costAbs[lastIdx];
    const lastDiscAbs = monthly.discAbs[lastIdx];
    const lastAov = lastOrd > 0 ? lastNet / lastOrd : 0;

    // Average cycle time for latest month vs overall (strictly from in-scope rows)
    const lastKey = monthly.keys[lastIdx];
    const lastRows = scopeRows.filter((r) => String(r[F.ym]) === lastKey);
    const lastCycle = F.cycle && lastRows.length > 0 ? avgField(lastRows, F.cycle) : null;

    return {
      hasTrend: true,
      lastLabel: monthly.labels[lastIdx],
      avgMonthlyNet,
      avgMonthlyQty,
      avgMonthlyOrders,
      avgMonthlyCost,
      avgMonthlyDiscAbs,
      latestVsAvgNetAbs: lastNet - avgMonthlyNet,
      netStatus: getKPIStatus('net_revenue', lastNet, avgMonthlyNet),
      qtyStatus: getKPIStatus('order_quantity', lastQty, avgMonthlyQty),
      ordStatus: getKPIStatus('sales_orders', lastOrd, avgMonthlyOrders),
      gmPctStatus: getKPIStatus('gross_margin_pct', lastGm, totals.marginPct),
      discRateStatus: getKPIStatus('discount_rate_pct', lastDisc, totals.discPct),
      aovStatus: getKPIStatus('avg_order_value', lastAov, totals.avgDocVal),
      costStatus: getKPIStatus('cost_of_sales', lastCost, avgMonthlyCost),
      discAbsStatus: getKPIStatus('discount_amount', lastDiscAbs, avgMonthlyDiscAbs),
      cycleStatus: getKPIStatus('fulfillment_days', lastCycle, totals.avgCycle),
    };
  }, [monthly, totals, scopeRows, F.ym, F.cycle]);

  // Shared conditional margin badge renderer
  const renderGmBadge = (v) => (
    <span className={`sac-cond-badge ${v >= 32 ? 'pos' : v >= 24 ? 'warn' : 'neg'}`}>
      {v.toFixed(1)}%
    </span>
  );

  // =========================================================================
  // 10 DISTINCT DASHBOARD PAGE RENDERERS (Aligned to Slides 7–16)
  // =========================================================================

  const renderExecutivePage = () => {
    const byOrg = aggregateBy(F.org, F.net);
    const byChannel = aggregateBy(F.channel, F.net);
    const byProdGrp = aggregateBy(F.prodGrp || F.division, F.net);
    const totalCh = byChannel.reduce((a, b) => a + b.value, 0) || 1;
    const catSlot = F.prodGrp ? 'mat_group' : 'division';
    const monthInsight = buildMonthlyInsight(monthly.labels, monthly.net, { currency });
    const orgInsight = buildRankingInsight(byOrg.map((o) => ({ ...o, name: `Org ${o.name}` })), { entityLabel: 'Sales Org', currency });
    const catInsight = buildRankingInsight(byProdGrp, { entityLabel: 'Category', currency });
    const topOrg = byOrg[0];
    const topCat = byProdGrp[0];
    const execTakeaway = topOrg && topCat && totals.net > 0
      ? `Org ${topOrg.name} leads with ${fmtCompactCurrency(topOrg.value, currency)} (${((topOrg.value / totals.net) * 100).toFixed(1)}% share) · Top category: ${topCat.name} (${((topCat.value / totals.net) * 100).toFixed(1)}%) · Overall GM: ${totals.marginPct !== null ? `${totals.marginPct.toFixed(1)}%` : 'N/A'} (${snapshot.cancelledRows.length} cancelled excluded).`
      : '';

    return (
      <>
        {execTakeaway && (
          <div className="sac-insight-banner" role="note">
            <Lightbulb size={13} color="#1769C2" style={{ flexShrink: 0 }} aria-hidden="true" />
            <span className="sac-insight-label">Key Insight</span>
            <span>{execTakeaway}</span>
          </div>
        )}
        <KPIGrid count={7}>
          <KPICard
            title={sem.m.netRevenue?.label || 'Net Order Value'}
            value={fmtCompactCurrency(totals.net, currency)}
            unit={currency}
            comparison={variances.hasTrend ? `Avg/mo ${fmtCompactCurrency(variances.avgMonthlyNet, currency)}` : `${scopeRows.length} lines`}
            status={variances.netStatus}
            historicalValues={monthly.net}
            tooltip={`Total Net Order Value. Variance shows latest month (${variances.lastLabel || '—'}) vs monthly average.`}
            unavailable={!F.net}
          />
          <KPICard
            title={sem.m.grossRevenue?.label || 'Gross Order Value'}
            value={fmtCompactCurrency(totals.gross, currency)}
            unit={currency}
            comparison={F.disc ? `Disc ${fmtCompactCurrency(totals.disc, currency)}` : 'Before discounts'}
            status={getKPIStatus('gross_revenue', totals.net, totals.gross)}
            historicalValues={monthly.gross}
            tooltip="Gross Order Value prior to commercial discounts (negative % reflects discount deduction)."
            unavailable={!F.gross}
          />
          <KPICard
            title="Gross Margin %"
            value={totals.marginPct !== null ? `${totals.marginPct.toFixed(1)}%` : '—'}
            comparison={totals.margin !== null ? `GM ${fmtCompactCurrency(totals.margin, currency)}` : ''}
            status={variances.gmPctStatus}
            historicalValues={monthly.marginPct}
            tooltip={`Overall Gross Margin %. Variance shows latest month (${variances.lastLabel || '—'}) vs overall average in percentage points (pp).`}
            unavailable={totals.marginPct === null}
            unavailableHint="Needs Net & Cost"
          />
          <KPICard
            title={sem.m.orderQuantity?.label || 'Order Quantity'}
            value={fmtNumber(totals.qty)}
            unit={unit}
            comparison={variances.hasTrend ? `Avg/mo ${fmtNumber(Math.round(variances.avgMonthlyQty))}` : 'Homogeneous UoM'}
            status={variances.qtyStatus}
            historicalValues={monthly.qty}
            tooltip={`Total ordered quantity (${unit}). Variance shows latest month vs monthly average.`}
            unavailable={!F.qty}
          />
          <KPICard
            title="Sales Orders"
            value={fmtNumber(totals.docs)}
            comparison={variances.hasTrend ? `Avg/mo ${variances.avgMonthlyOrders.toFixed(1)}` : `${scopeRows.length} lines`}
            status={variances.ordStatus}
            historicalValues={monthly.count}
            tooltip="Distinct sales order documents. Variance compares latest month vs monthly average."
            unavailable={!F.doc && !sem.m.docCountMeasure}
          />
          <KPICard
            title="Avg Order Value"
            value={fmtCompactCurrency(totals.avgDocVal, currency)}
            unit={currency}
            comparison={`Net ÷ ${totals.docs} docs`}
            status={variances.aovStatus}
            historicalValues={monthly.aov}
            tooltip="Average net value per sales order. Variance compares latest month vs overall average."
            unavailable={!F.net || (!F.doc && !sem.m.docCountMeasure)}
          />
          <KPICard
            title={sem.m.backlogValue?.label || 'Open Backlog'}
            value={totals.backlogLatest !== null ? fmtCompactCurrency(totals.backlogLatest, currency) : '—'}
            unit={currency}
            comparison={`${totals.openRows.length} open item(s)`}
            delta={totals.net > 0 && totals.backlogLatest !== null ? `${((totals.backlogLatest / totals.net) * 100).toFixed(1)}% share` : ''}
            tone={totals.backlogLatest > 0 ? 'neutral' : 'positive'}
            historicalValues={monthly.backlog}
            tooltip="Semi-additive open/in-fulfillment order backlog (lower is favourable)."
            unavailable={!F.backlog}
          />
        </KPIGrid>

        <DashboardSection layout="wide-left">
          <ChartCard
            title={`${sem.m.netRevenue?.label || 'Net Value'} by Month`}
            subtitle={`${currency} | Avg reference`}
            height={224}
            interactive={true}
            empty={monthly.labels.length === 0}
            unavailable={!F.ym || !F.net}
            unavailableMessage="Requires a time dimension and monetary measure."
            option={buildColumnOption(monthly.labels, [{ name: 'Net Value', data: monthly.net }], {
              currency,
              showAvgLine: true,
              activeCategory:
                typeof activeFilters.month === 'string' && activeFilters.month !== 'ALL'
                  ? fmtMonthShort(activeFilters.month)
                  : null,
            })}
            footerNote={monthInsight}
            onChartClick={(params) => {
              const key = monthly.keys[params.dataIndex];
              if (key) toggleFilter('month', key);
            }}
          />
          <ChartCard
            title="Cumulative Net Revenue"
            subtitle={currency}
            sacType="line"
            height={224}
            empty={monthly.labels.length === 0}
            unavailable={!F.ym || !F.net}
            unavailableMessage="Requires a time dimension and monetary measure."
            option={buildLineOption(monthly.labels, [{ name: 'Cumulative', data: monthly.cumNet, color: SAC_THEME.navy }], { currency })}
          />
        </DashboardSection>

        <DashboardSection layout="three">
          <ChartCard
            title={`Net Value by ${sem.d.salesOrgDim?.label || 'Organization'}`}
            subtitle={currency}
            height={208}
            interactive={true}
            empty={byOrg.length === 0}
            unavailable={!F.org || !F.net}
            unavailableMessage="Requires an organization dimension."
            option={buildHorizontalBarOption(byOrg.map((x) => `Org ${x.name}`), byOrg.map((x) => x.value), { currency, highlightTop: true })}
            footerNote={orgInsight}
            onChartClick={(p) => {
              const item = byOrg[p.dataIndex];
              if (item) toggleFilter('sales_org', item.name);
            }}
          />
          <ChartCard
            title={`Revenue by ${sem.d.channelDim?.label || 'Channel'}`}
            subtitle="Share %"
            sacType="donut"
            height={208}
            interactive={true}
            empty={byChannel.length === 0}
            unavailable={!F.channel || !F.net}
            unavailableMessage="Requires a distribution channel dimension."
          >
            <div className="sac-donut-split">
              <div style={{ flex: 1, height: '100%', minWidth: 0 }}>
                <ReactECharts
                  option={{ animation: true, animationDuration: 260, ...buildDonutOption(byChannel.map((x) => ({ name: x.name, value: x.value })), fmtCompactCurrency(totals.net, currency)) }}
                  notMerge={true}
                  style={{ height: '100%', width: '100%' }}
                  opts={{ renderer: 'svg' }}
                  onEvents={{
                    click: (p) => {
                      const item = byChannel[p.dataIndex];
                      if (item) toggleFilter('channel', item.name);
                    },
                  }}
                />
              </div>
              <div className="sac-donut-legend">
                {byChannel.map((c, idx) => {
                  const isActive = activeFilters.channel === c.name;
                  return (
                    <button
                      key={c.name}
                      type="button"
                      className={`sac-donut-leg-row ${isActive ? 'active' : ''}`}
                      onClick={() => toggleFilter('channel', c.name)}
                      title={`Filter by ${c.name}`}
                    >
                      <span className="sac-leg-swatch" style={{ background: [SAC_THEME.navy, SAC_THEME.blue, SAC_THEME.lightBlue, '#9ECAE1'][idx % 4] }} />
                      <div style={{ textAlign: 'left' }}>
                        <div className="sac-leg-name">{c.name}</div>
                        <div className="sac-leg-val">
                          {((c.value / totalCh) * 100).toFixed(1)}% | {fmtCompactCurrency(c.value, currency)}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </ChartCard>
          <ChartCard
            title={`Net Value by ${(sem.d.productGroupDim || sem.d.divisionDim)?.label || 'Category'}`}
            subtitle={currency}
            height={208}
            interactive={true}
            empty={byProdGrp.length === 0}
            unavailable={byProdGrp.length === 0 && !F.prodGrp && !F.division}
            unavailableMessage="Requires a product category or division dimension."
            option={buildColumnOption(byProdGrp.map((x) => x.name), [{ name: 'Net Value', data: byProdGrp.map((x) => x.value), color: SAC_THEME.secondaryBlue }], { currency })}
            footerNote={catInsight}
            onChartClick={(p) => {
              const item = byProdGrp[p.dataIndex];
              if (item) toggleFilter(catSlot, item.name);
            }}
          />
        </DashboardSection>
      </>
    );
  };

  const renderTrendPage = () => {
    const qtrRows = aggregateBy(F.qtr, F.net);
    const qtrSorted = [...qtrRows].sort((a, b) => a.name.localeCompare(b.name));
    const latestMonthIdx = monthly.keys.length - 1;
    const latestVal = latestMonthIdx >= 0 ? monthly.net[latestMonthIdx] : 0;
    const avgMonthly = monthly.net.length > 0 ? monthly.net.reduce((a, b) => a + b, 0) / monthly.net.length : 0;
    let peakIdx = 0;
    monthly.net.forEach((v, i) => { if (v > monthly.net[peakIdx]) peakIdx = i; });
    const latestQtr = qtrSorted[qtrSorted.length - 1];

    const seasonMatrix = buildMatrix(F.org || F.region, F.ym, (bucket) => {
      const mAvg = avgMonthly || 1;
      return (sumField(bucket, F.net) / mAvg) * 100;
    });

    return (
      <>
        <KPIGrid count={6}>
          <KPICard
            title={`Latest Month (${monthly.labels[latestMonthIdx] || '—'})`}
            value={fmtCompactCurrency(latestVal, currency)}
            unit={currency}
            comparison={`Avg ${fmtCompactCurrency(avgMonthly, currency)}`}
            status={variances.hasTrend ? { ...variances.netStatus, formattedVariance: fmtSignedCompactCurrency(variances.latestVsAvgNetAbs, currency, false) } : null}
            historicalValues={monthly.net}
            unavailable={latestMonthIdx < 0}
          />
          <KPICard
            title={`Latest Quarter (${latestQtr?.name || '—'})`}
            value={latestQtr ? fmtCompactCurrency(latestQtr.value, currency) : '—'}
            unit={currency}
            comparison={`${latestQtr?.count || 0} line(s)`}
            status={qtrSorted.length >= 2 ? getKPIStatus('net_revenue', latestQtr.value, qtrSorted[qtrSorted.length - 2].value) : null}
            historicalValues={qtrSorted.map((q) => q.value)}
            unavailable={!latestQtr}
          />
          <KPICard
            title="Total Period Value"
            value={fmtCompactCurrency(totals.net, currency)}
            unit={currency}
            comparison={`${monthly.keys.length} month(s)`}
            status={variances.netStatus}
            historicalValues={monthly.cumNet}
            unavailable={!F.net}
          />
          <KPICard
            title="Avg Monthly Value"
            value={fmtCompactCurrency(avgMonthly, currency)}
            unit={currency}
            comparison="Arithmetic mean"
            tone="neutral"
            historicalValues={monthly.net}
            trendDirection={computeHistoricalTrendDirection(monthly.net)}
            unavailable={monthly.net.length === 0}
          />
          <KPICard
            title="Peak Month"
            value={monthly.labels[peakIdx] || '—'}
            comparison={monthly.net[peakIdx] ? fmtCompactCurrency(monthly.net[peakIdx], currency) : ''}
            status={avgMonthly > 0 ? getKPIStatus('net_revenue', monthly.net[peakIdx], avgMonthly) : null}
            unavailable={monthly.net.length === 0}
          />
          <KPICard
            title="Avg Fulfillment Days"
            value={totals.avgCycle !== null ? totals.avgCycle.toFixed(1) : '—'}
            unit="days"
            comparison="Lower is favourable"
            status={variances.cycleStatus}
            historicalValues={monthly.cycle}
            unavailable={totals.avgCycle === null}
          />
        </KPIGrid>

        <DashboardSection layout="wide-left">
          <ChartCard
            title="Monthly Net Value & Discount Rate %"
            subtitle={`${currency} | % right axis`}
            sacType="combination_column_line"
            height={224}
            interactive={true}
            empty={monthly.labels.length === 0}
            option={buildComboOption(monthly.labels, 'Net Value', monthly.net, 'Discount %', monthly.discPct, { currency, lineIsPercent: true })}
            onChartClick={(p) => {
              const key = monthly.keys[p.dataIndex];
              if (key) toggleFilter('month', key);
            }}
          />
          <ChartCard
            title="Net Value by Quarter"
            subtitle={currency}
            height={224}
            empty={qtrSorted.length === 0}
            unavailable={!F.qtr}
            unavailableMessage="Requires a fiscal quarter dimension."
            option={buildColumnOption(qtrSorted.map((q) => q.name), [{ name: 'Quarterly Net Value', data: qtrSorted.map((q) => q.value), color: SAC_THEME.blue }], { currency, showLabels: true })}
          />
        </DashboardSection>

        <DashboardSection layout="wide-right">
          <ChartCard
            title="Cumulative Net Value Trend"
            subtitle={currency}
            sacType="line"
            height={210}
            empty={monthly.labels.length === 0}
            option={buildLineOption(monthly.labels, [{ name: 'Cumulative Net Value', data: monthly.cumNet }], { currency })}
          />
          <Heatmap
            title={`Period Intensity Index (${sem.d.salesOrgDim?.label || 'Region'} × Month)`}
            subtitle="avg = 100"
            height={210}
            xLabels={seasonMatrix.xLabels.map(fmtMonthShort)}
            yLabels={seasonMatrix.yLabels}
            data={seasonMatrix.data}
            colorScale="diverging"
            valueFormatter={(v) => String(Math.round(v))}
            footerNote={buildMatrixInsight(seasonMatrix, { unit: '', label: 'index' })}
            unavailable={!F.ym || (!F.org && !F.region)}
            unavailableMessage="Requires a time dimension and organization or region dimension."
          />
        </DashboardSection>
      </>
    );
  };

  const renderSalesAreaPage = () => {
    const byOrg = aggregateBy(F.org, F.net);
    const wfSteps = [
      ...byOrg.map((o) => ({ label: `Org ${o.name}`, value: o.value, type: 'plus' })),
      { label: 'Total Net', value: totals.net, type: 'total' },
    ];
    const orgXProd = buildMatrix(F.org, F.prodGrp, (b) => sumField(b, F.net) / 1000);
    const gmMatrix = buildMatrix(F.org, F.prodGrp, (b) => {
      const n = sumField(b, F.net);
      const c = sumField(b, F.cost);
      return n > 0 ? ((n - c) / n) * 100 : 0;
    });

    const orgNames = byOrg.map((o) => o.name);
    const chNames = Array.from(new Set(scopeRows.map((r) => String(r[F.channel] ?? 'N/A')))).sort();
    const stackSeries = chNames.map((ch) => ({
      name: ch,
      data: orgNames.map((org) => {
        const orgRows = scopeRows.filter((r) => String(r[F.org]) === org);
        const orgSum = sumField(orgRows, F.net) || 1;
        const chSum = sumField(orgRows.filter((r) => String(r[F.channel]) === ch), F.net);
        return Number(((chSum / orgSum) * 100).toFixed(1));
      }),
    }));

    const areaMap = new Map();
    scopeRows.forEach((r) => {
      const key = `${r[F.org] || '-'} / ${r[F.channel] || '-'}`;
      if (!areaMap.has(key)) areaMap.set(key, []);
      areaMap.get(key).push(r);
    });
    const areaRows = Array.from(areaMap.entries())
      .map(([area, bucket]) => {
        const n = sumField(bucket, F.net);
        const c = sumField(bucket, F.cost);
        return {
          area,
          net: n,
          gmPct: n > 0 && F.cost ? ((n - c) / n) * 100 : 0,
          share: totals.net > 0 ? (n / totals.net) * 100 : 0,
          orders: F.doc ? countDistinct(bucket, F.doc) : bucket.length,
        };
      })
      .sort((a, b) => b.net - a.net);

    return (
      <>
        <DashboardSection layout="half">
          <ChartCard
            title={`Net Value Contribution Bridge by ${sem.d.salesOrgDim?.label || 'Organization'}`}
            subtitle={currency}
            sacType="waterfall"
            height={235}
            interactive={true}
            empty={byOrg.length === 0}
            unavailable={!F.org || !F.net}
            unavailableMessage="Requires Sales Organization and monetary measure."
            option={buildWaterfallOption(wfSteps, { currency })}
            onChartClick={(p) => {
              const o = byOrg[p.dataIndex];
              if (o) toggleFilter('sales_org', o.name);
            }}
          />
          <Heatmap
            title={`Net Value (${currency} K) — Sales Org × ${sem.d.productGroupDim?.label || 'Product Group'}`}
            subtitle="Simulated"
            height={235}
            xLabels={orgXProd.xLabels}
            yLabels={orgXProd.yLabels}
            data={orgXProd.data}
            valueFormatter={(v) => `${v.toFixed(0)}K`}
            unavailable={!F.org || !F.prodGrp}
            unavailableMessage="Requires Sales Organization and Product Category dimensions."
          />
        </DashboardSection>

        <DashboardSection layout="three">
          <ChartCard
            title="Channel Mix by Sales Organization"
            subtitle="% of net revenue"
            sacType="stacked_bar_column"
            height={235}
            interactive={true}
            empty={orgNames.length === 0}
            unavailable={!F.org || !F.channel}
            unavailableMessage="Requires Sales Organization and Distribution Channel dimensions."
            option={buildStacked100BarOption(orgNames.map((o) => `Org ${o}`), stackSeries)}
            onChartClick={(p) => {
              if (p.seriesName) toggleFilter('channel', p.seriesName);
            }}
          />
          <Heatmap
            title={`Gross Margin % — Sales Org × ${sem.d.productGroupDim?.label || 'Category'}`}
            subtitle="CY Simulated"
            height={235}
            xLabels={gmMatrix.xLabels}
            yLabels={gmMatrix.yLabels}
            data={gmMatrix.data}
            valueFormatter={(v) => `${v.toFixed(1)}%`}
            footerNote={buildMatrixInsight(gmMatrix, { unit: '%', label: 'GM%' })}
            unavailable={!F.org || !F.prodGrp || !F.cost}
            unavailableMessage="Requires Organization, Product Category, Net Value, and Cost Amount."
          />
          <AnalyticalTable
            title="Top Sales Areas (Org × Channel)"
            subtitle={currency}
            height={235}
            columns={[
              { key: 'area', label: 'Sales Area' },
              { key: 'net', label: 'Net Rev', align: 'right', numeric: true, render: (v) => fmtCompactCurrency(v, currency) },
              { key: 'gmPct', label: 'GM %', align: 'right', numeric: true, render: renderGmBadge },
              { key: 'share', label: 'Share', align: 'right', numeric: true, render: (v) => `${v.toFixed(1)}%` },
            ]}
            rows={areaRows.slice(0, 8)}
            unavailable={!F.org || !F.channel}
            unavailableMessage="Requires Sales Organization and Channel dimensions."
          />
        </DashboardSection>
      </>
    );
  };

  const renderSalesTeamPage = () => {
    const hasTeamDims = Boolean(F.office || F.group || F.emp);
    const byCompany = aggregateBy(sem.d.companyDim?.technical_name, F.net);
    const byOrg = aggregateBy(F.org, F.net);

    return (
      <>
        <KPIGrid count={6}>
          <KPICard title="Sales Offices" unavailable={!F.office} unavailableHint="Not in sample AM" />
          <KPICard title="Sales Groups" unavailable={!F.group} unavailableHint="Not in sample AM" />
          <KPICard title="Sales Employees" unavailable={!F.emp} unavailableHint="Not in sample AM" />
          <KPICard title="Active Sales Orgs" value={fmtNumber(byOrg.length)} comparison="Org hierarchy fallback" unavailable={!F.org} />
          <KPICard title="Company Codes" value={fmtNumber(byCompany.length)} comparison="Legal entities" unavailable={!sem.d.companyDim} />
          <KPICard title="Total Net Value" value={fmtCompactCurrency(totals.net, currency)} unit={currency} comparison={`${totals.docs} orders`} unavailable={!F.net} />
        </KPIGrid>

        <DashboardSection layout="half">
          <ChartCard
            title="Sales Office Ranking"
            height={224}
            unavailable={!F.office}
            unavailableMessage="Current sample model does not expose a Sales Office dimension (e.g., SalesOffice / VKBUR). Add it to the Datasphere AM or S/4HANA CDS view to enable team rankings."
          />
          <AnalyticalTable
            title="Sales Group Scorecard"
            height={224}
            unavailable={!F.group}
            unavailableMessage="Current sample model does not expose a Sales Group dimension (e.g., SalesGroup / VKGRP). No fabricated data shown."
          />
        </DashboardSection>

        <DashboardSection layout="half">
          <ChartCard
            title="Top Sales Employees"
            height={224}
            unavailable={!hasTeamDims || !F.emp}
            unavailableMessage="Current sample model does not expose a Sales Employee partner dimension. Showing available Organizational breakdown alongside."
          />
          <ChartCard
            title={`Available Breakdown: ${sem.d.salesOrgDim?.label || 'Company Code'}`}
            subtitle={`${currency} | Discovered`}
            height={224}
            interactive={true}
            empty={byOrg.length === 0}
            option={buildHorizontalBarOption(byOrg.map((x) => `Org ${x.name}`), byOrg.map((x) => x.value), { currency, highlightTop: true })}
            footerNote={buildRankingInsight(byOrg.map((o) => ({ ...o, name: `Org ${o.name}` })), { entityLabel: 'Sales Org', currency })}
            onChartClick={(p) => {
              const item = byOrg[p.dataIndex];
              if (item) toggleFilter('sales_org', item.name);
            }}
          />
        </DashboardSection>
      </>
    );
  };

  const renderCustomersPage = () => {
    const abc = computeAbcClassification(scopeRows, F.cust, F.net);
    const byCust = abc.items;
    const byGrp = aggregateBy(F.custGrp, F.net);
    const byCountry = aggregateBy(F.country || F.region, F.net);
    const topSlice = custTopN === 0 ? byCust : byCust.slice(0, custTopN);
    const top10Sum = byCust.slice(0, 10).reduce((a, b) => a + b.value, 0);
    const totalCustRev = abc.total || 1;
    const cumPct = byCust.map((c) => c.cumPct);

    return (
      <>
        <KPIGrid count={6}>
          <KPICard title="Active Customers" value={fmtNumber(totals.activeCustomers)} comparison="In-scope (excl. cancel)" historicalValues={monthly.activeCust} tone="neutral" unavailable={!F.cust} />
          <KPICard title="Revenue / Customer" value={totals.activeCustomers ? fmtCompactCurrency(totals.net / totals.activeCustomers, currency) : '—'} unit={currency} comparison="Average" unavailable={!F.cust || !F.net} />
          <KPICard title="Top-10 Share" value={`${((top10Sum / totalCustRev) * 100).toFixed(1)}%`} comparison="Concentration" tone="neutral" unavailable={!F.cust} />
          <KPICard title="A-Customers (80%)" value={fmtNumber(abc.aCount)} comparison={`B ${abc.bCount} | C ${abc.cCount} of ${byCust.length}`} delta="ABC Pareto" tone="positive" unavailable={!F.cust} />
          <KPICard title="Avg Order Value" value={fmtCompactCurrency(totals.avgDocVal, currency)} unit={currency} comparison={`${totals.docs} orders (${snapshot.linesPerDoc.toFixed(1)} l/o)`} unavailable={!F.net} />
          <KPICard title="In-Scope Net Value" value={fmtCompactCurrency(totals.net, currency)} unit={currency} comparison={`Excl. ${totals.cancelledRows.length} cancelled`} unavailable={!F.net} />
        </KPIGrid>

        <DashboardSection layout="half">
          <ChartCard
            title={`Customers — Net Revenue (${custTopN === 0 ? 'All' : `Top ${custTopN}`})`}
            subtitle={currency}
            height={224}
            interactive={true}
            headerExtra={renderTopNSwitch(custTopN, setCustTopN)}
            empty={topSlice.length === 0}
            unavailable={!F.cust || !F.net}
            unavailableMessage="Requires Customer and Net Value fields."
            option={buildHorizontalBarOption(topSlice.map((c) => c.name), topSlice.map((c) => c.value), { currency, highlightTop: true })}
            onChartClick={(p) => {
              const item = topSlice[p.dataIndex];
              if (item) toggleFilter('customer', item.name);
            }}
          />
          <ChartCard
            title={`Net Revenue by ${sem.d.customerGroupDim?.label || 'Customer Group'}`}
            subtitle={currency}
            height={224}
            interactive={true}
            empty={byGrp.length === 0}
            unavailable={!F.custGrp || !F.net}
            unavailableMessage="Requires Customer Segment / Group dimension."
            option={buildHorizontalBarOption(byGrp.map((c) => c.name), byGrp.map((c) => c.value), { currency, color: SAC_THEME.secondaryBlue, highlightTop: true })}
            onChartClick={(p) => {
              const item = byGrp[p.dataIndex];
              if (item) toggleFilter('cust_group', item.name);
            }}
          />
        </DashboardSection>

        <DashboardSection layout="wide-left">
          <ChartCard
            title="Customer Pareto — Combo Column & Line (ABC)"
            subtitle="A ≤80% | B ≤95% | C >95%"
            sacType="combination_column_line"
            height={216}
            interactive={true}
            empty={byCust.length === 0}
            unavailable={!F.cust || !F.net}
            unavailableMessage="Requires Customer and Net Value fields."
            option={buildParetoOption(byCust.map((c) => c.name), byCust.map((c) => c.value), cumPct, { currency })}
            footerNote={buildAbcInsight(abc, 'customer')}
            onChartClick={(p) => {
              const item = byCust[p.dataIndex];
              if (item) toggleFilter('customer', item.name);
            }}
          />
          <AnalyticalTable
            title={`Net Revenue by ${(sem.d.countryDim || sem.d.regionDim)?.label || 'Country'}`}
            subtitle={currency}
            height={216}
            columns={[
              { key: 'name', label: 'Country' },
              { key: 'value', label: 'Net Rev', align: 'right', numeric: true, render: (v) => fmtCompactCurrency(v, currency) },
              { key: 'count', label: 'Rows', align: 'right', numeric: true },
              { key: 'share', label: 'Share', align: 'right', numeric: true, render: (v) => `${v.toFixed(1)}%` },
            ]}
            rows={byCountry.map((c) => ({ ...c, share: totalCustRev > 0 ? (c.value / totalCustRev) * 100 : 0 }))}
            unavailable={!F.country && !F.region}
            unavailableMessage="Requires Country or Region dimension."
          />
        </DashboardSection>
      </>
    );
  };

  const renderRetentionPage = () => {
    const custCounts = new Map();
    scopeRows.forEach((r) => {
      if (!F.cust) return;
      const c = String(r[F.cust]);
      custCounts.set(c, (custCounts.get(c) || 0) + 1);
    });
    const repeatCusts = Array.from(custCounts.values()).filter((cnt) => cnt >= 2).length;
    const repeatRate = custCounts.size > 0 ? (repeatCusts / custCounts.size) * 100 : 0;

    const segMap = F.custGrp ? groupRowsBy(scopeRows, F.custGrp) : new Map();
    const segRows = Array.from(segMap.entries()).map(([grp, bucket]) => ({
      grp,
      active: F.cust ? countDistinct(bucket, F.cust) : bucket.length,
      orders: F.doc ? countDistinct(bucket, F.doc) : bucket.length,
      net: sumField(bucket, F.net),
    }));

    return (
      <>
        <KPIGrid count={6}>
          <KPICard title="Active Customers" value={fmtNumber(totals.activeCustomers)} comparison="Observed in sample" unavailable={!F.cust} />
          <KPICard title="New Customers" unavailable={true} unavailableHint="Needs multi-year history" />
          <KPICard title="Lost Customers" unavailable={true} unavailableHint="Needs PY customer set" />
          <KPICard title="Retention Rate" unavailable={true} unavailableHint="Needs PY vs CY history" />
          <KPICard title="Repeat Order Rate" value={`${repeatRate.toFixed(1)}%`} comparison={`${repeatCusts} of ${custCounts.size} repeat`} delta="Sample only" tone="neutral" unavailable={!F.cust} />
          <KPICard title="At-Risk Customers" unavailable={true} unavailableHint="Needs rolling history" />
        </KPIGrid>

        <DashboardSection layout="half">
          <ChartCard
            title="Customer Movement (PY → CY)"
            height={224}
            unavailable={true}
            unavailableMessage="Requires multi-year billing history (Previous Year vs Current Year customer snapshots) to classify Retained, Lost, and New customers accurately."
          />
          <ChartCard
            title="Monthly Active Customers (Observed)"
            subtitle="Distinct accounts / month"
            height={224}
            interactive={true}
            empty={monthly.keys.length === 0}
            unavailable={!F.ym || !F.cust}
            unavailableMessage="Requires time and customer dimensions."
            option={buildColumnOption(
              monthly.labels,
              [{
                name: 'Active Customers',
                data: monthly.keys.map((k) => countDistinct(scopeRows.filter((r) => String(r[F.ym]) === k), F.cust)),
                color: SAC_THEME.blue,
              }],
              { showLabels: true }
            )}
            onChartClick={(p) => {
              const key = monthly.keys[p.dataIndex];
              if (key) toggleFilter('month', key);
            }}
          />
        </DashboardSection>

        <DashboardSection layout="half">
          <AnalyticalTable
            title="Active Customers by Segment"
            subtitle="Simulated sample"
            height={216}
            columns={[
              { key: 'grp', label: 'Customer Segment' },
              { key: 'active', label: 'Active Cust.', align: 'right', numeric: true },
              { key: 'orders', label: 'Orders', align: 'right', numeric: true },
              { key: 'net', label: 'Net Rev', align: 'right', numeric: true, render: (v) => fmtCompactCurrency(v, currency) },
            ]}
            rows={segRows}
            unavailable={!F.custGrp}
            unavailableMessage="Requires Customer Segment / Group dimension."
          />
          <ChartCard
            title="New & At-Risk Customer Watch List"
            height={216}
            unavailable={true}
            unavailableMessage="First-billing-date and inactivity flags require historical customer master / billing cube metadata."
          />
        </DashboardSection>
      </>
    );
  };

  const renderProductsPage = () => {
    const prodAbc = computeAbcClassification(scopeRows, F.prod, F.net);
    const byProd = prodAbc.items;
    const byProdGrp = aggregateBy(F.prodGrp, F.net);
    const topProds = prodTopN === 0 ? byProd : byProd.slice(0, prodTopN);
    const totalProdRev = prodAbc.total || 1;
    const top10Share = (byProd.slice(0, 10).reduce((a, b) => a + b.value, 0) / totalProdRev) * 100;

    const uomMap = F.uom ? groupRowsBy(scopeRows, F.uom) : new Map();
    const uomRows = Array.from(uomMap.entries()).map(([u, bucket]) => ({
      uom: u,
      qty: sumField(bucket, F.qty),
      lines: bucket.length,
    }));

    const aspRows = topProds.slice(0, 6).map((p) => {
      const q = sumField(p.bucket, F.qty);
      return {
        name: p.name,
        uom: p.bucket[0]?.[F.uom] || unit,
        qty: q,
        asp: q > 0 ? p.value / q : 0,
      };
    });

    return (
      <>
        <KPIGrid count={6}>
          <KPICard title={sem.m.orderQuantity?.label || 'Order Quantity'} value={fmtNumber(totals.qty)} unit={unit} comparison={variances.hasTrend ? `Avg/mo ${fmtNumber(Math.round(variances.avgMonthlyQty))}` : 'Ordered units'} status={variances.qtyStatus} historicalValues={monthly.qty} unavailable={!F.qty} />
          <KPICard title="Active Products" value={fmtNumber(totals.activeProducts)} comparison={`${byProdGrp.length} categories`} unavailable={!F.prod} />
          <KPICard title="Top-10 Share" value={`${top10Share.toFixed(1)}%`} comparison="Concentration" unavailable={!F.prod} />
          <KPICard title="Avg Selling Price" value={totals.qty > 0 ? fmtCompactCurrency(totals.net / totals.qty, currency, true) : '—'} comparison={`per ${unit}`} unavailable={!F.qty || !F.net} />
          <KPICard title="Product Categories" value={fmtNumber(byProdGrp.length)} comparison="Portfolio breadth" unavailable={!F.prodGrp} />
          <KPICard title="Gross Order Value" value={fmtCompactCurrency(totals.gross, currency)} unit={currency} comparison="Before discounts" unavailable={!F.gross} />
        </KPIGrid>

        <DashboardSection layout="half">
          <ChartCard
            title={`Products — Net Revenue (${prodTopN === 0 ? 'All' : `Top ${prodTopN}`})`}
            subtitle={currency}
            height={224}
            interactive={true}
            headerExtra={renderTopNSwitch(prodTopN, setProdTopN)}
            empty={topProds.length === 0}
            unavailable={!F.prod || !F.net}
            unavailableMessage="Requires Product and Net Value fields."
            option={buildHorizontalBarOption(topProds.map((p) => p.name), topProds.map((p) => p.value), { currency, highlightTop: true })}
            onChartClick={(p) => {
              const item = topProds[p.dataIndex];
              if (item) toggleFilter('material', item.name);
            }}
          />
          <ChartCard
            title={`Net Revenue by ${sem.d.productGroupDim?.label || 'Product Group'}`}
            subtitle={currency}
            height={224}
            interactive={true}
            empty={byProdGrp.length === 0}
            unavailable={!F.prodGrp || !F.net}
            unavailableMessage="Requires Product Category dimension."
            option={buildHorizontalBarOption(byProdGrp.map((p) => p.name), byProdGrp.map((p) => p.value), { currency, color: SAC_THEME.secondaryBlue, highlightTop: true })}
            onChartClick={(p) => {
              const item = byProdGrp[p.dataIndex];
              if (item) toggleFilter('mat_group', item.name);
            }}
          />
        </DashboardSection>

        <DashboardSection layout="three">
          <AnalyticalTable
            title="Quantity by Unit of Measure"
            subtitle="Always with UoM"
            height={216}
            columns={[
              { key: 'uom', label: 'UoM' },
              { key: 'qty', label: 'Quantity', align: 'right', numeric: true, render: (v) => fmtNumber(v) },
              { key: 'lines', label: 'Lines', align: 'right', numeric: true },
            ]}
            rows={uomRows}
            unavailable={!F.uom || !F.qty}
            unavailableMessage="Requires Quantity and Unit of Measure fields."
          />
          <AnalyticalTable
            title="Avg Selling Price — Top Products"
            subtitle={`${currency} / unit`}
            height={216}
            columns={[
              { key: 'name', label: 'Product' },
              { key: 'uom', label: 'UoM' },
              { key: 'qty', label: 'Qty', align: 'right', numeric: true, render: (v) => fmtNumber(v) },
              { key: 'asp', label: 'ASP', align: 'right', numeric: true, render: (v) => fmtCompactCurrency(v, currency, true) },
            ]}
            rows={aspRows}
            unavailable={!F.prod || !F.qty}
            unavailableMessage="Requires Product, Quantity, and Net Value fields."
          />
          <ChartCard
            title="Product Pareto — Combo Column & Line (ABC)"
            subtitle="A ≤80% | B ≤95% | C >95%"
            sacType="combination_column_line"
            height={216}
            interactive={true}
            empty={byProd.length === 0}
            unavailable={!F.prod || !F.net}
            unavailableMessage="Requires Product and Net Value fields."
            option={buildParetoOption(byProd.map((p) => p.name), byProd.map((p) => p.value), byProd.map((p) => p.cumPct), { currency })}
            footerNote={buildAbcInsight(prodAbc, 'product')}
            onChartClick={(p) => {
              const item = byProd[p.dataIndex];
              if (item) toggleFilter('material', item.name);
            }}
          />
        </DashboardSection>
      </>
    );
  };

  const renderMarginPage = () => {
    const bridgeSteps = [
      { label: 'Gross Value', value: totals.gross, type: 'total', color: SAC_THEME.lightBlue },
      { label: 'Discounts', value: -totals.disc, type: 'minus' },
      { label: 'Net Value', value: totals.net, type: 'total', color: SAC_THEME.blue },
      { label: 'Cost (COGS)', value: -totals.cost, type: 'minus' },
      { label: 'Gross Margin', value: totals.margin ?? 0, type: 'total', color: SAC_THEME.navy },
    ];

    const gmMatrix = buildMatrix(F.org, F.prodGrp, (b) => {
      const n = sumField(b, F.net);
      const c = sumField(b, F.cost);
      return n > 0 ? ((n - c) / n) * 100 : 0;
    });

    const gmByCat = (F.prodGrp ? Array.from(groupRowsBy(scopeRows, F.prodGrp).entries()) : [])
      .map(([name, bucket]) => {
        const n = sumField(bucket, F.net);
        const c = sumField(bucket, F.cost);
        return { name, gmPct: n > 0 ? Number((((n - c) / n) * 100).toFixed(1)) : 0 };
      })
      .sort((a, b) => b.gmPct - a.gmPct);

    const gmByRegion = ((F.region || F.channel) ? Array.from(groupRowsBy(scopeRows, F.region || F.channel).entries()) : [])
      .map(([name, bucket]) => {
        const n = sumField(bucket, F.net);
        const c = sumField(bucket, F.cost);
        return { name, gmPct: n > 0 ? Number((((n - c) / n) * 100).toFixed(1)) : 0 };
      })
      .sort((a, b) => b.gmPct - a.gmPct);

    const custMarginAll = (F.cust ? Array.from(groupRowsBy(scopeRows, F.cust).entries()) : [])
      .map(([name, bucket]) => {
        const n = sumField(bucket, F.net);
        const c = sumField(bucket, F.cost);
        return { name, net: n, gmPct: n > 0 ? ((n - c) / n) * 100 : 0 };
      })
      .sort((a, b) => b.gmPct - a.gmPct);
    const custMargin = custMarginAll.length > 6
      ? [...custMarginAll.slice(0, 3), ...custMarginAll.slice(-3)]
      : custMarginAll;

    return (
      <>
        <KPIGrid count={6}>
          <KPICard title="Gross Margin" value={totals.margin !== null ? fmtCompactCurrency(totals.margin, currency) : '—'} unit={currency} comparison="Net − Cost" delta={totals.marginPct !== null ? `${totals.marginPct.toFixed(1)}% GM` : ''} tone={totals.margin !== null && totals.margin > 0 ? 'positive' : 'negative'} historicalValues={monthly.marginAbs} unavailable={totals.margin === null} />
          <KPICard title="Gross Margin %" value={totals.marginPct !== null ? `${totals.marginPct.toFixed(1)}%` : '—'} comparison={`Overall avg ${totals.marginPct !== null ? totals.marginPct.toFixed(1) : '—'}%`} status={variances.gmPctStatus} historicalValues={monthly.marginPct} unavailable={totals.marginPct === null} />
          <KPICard title={sem.m.costAmount?.label || 'Cost of Sales'} value={fmtCompactCurrency(totals.cost, currency)} unit={currency} comparison={totals.net > 0 ? `${((totals.cost / totals.net) * 100).toFixed(1)}% of Net` : 'Lower is favourable'} status={variances.costStatus} historicalValues={monthly.costAbs} tooltip="Direct COGS (lower is favourable: rising cost is red ↑, falling cost is green ↓)." unavailable={!F.cost} />
          <KPICard title={sem.m.discountAmount?.label || 'Discount Amount'} value={fmtCompactCurrency(totals.disc, currency)} unit={currency} comparison="Lower is favourable" status={variances.discAbsStatus} historicalValues={monthly.discAbs} tooltip="Commercial discount deduction (lower is favourable)." unavailable={!F.disc} />
          <KPICard title={sem.m.discountRate?.label || 'Discount Rate %'} value={totals.discPct !== null ? `${totals.discPct.toFixed(1)}%` : '—'} comparison="Lower is favourable" status={variances.discRateStatus} historicalValues={monthly.discPct} unavailable={totals.discPct === null} />
          <KPICard title="Tax Amount" value={fmtCompactCurrency(totals.tax, currency)} unit={currency} comparison="Calculated tax" delta={totals.net > 0 ? `${((totals.tax / totals.net) * 100).toFixed(1)}% eff.` : ''} tone="neutral" historicalValues={monthly.taxAbs} trendDirection={computeHistoricalTrendDirection(monthly.taxAbs)} unavailable={!F.tax} />
        </KPIGrid>

        <DashboardSection layout="half">
          <ChartCard
            title="Gross-to-Margin Bridge (Waterfall)"
            subtitle={currency}
            sacType="waterfall"
            height={224}
            empty={rows.length === 0}
            unavailable={!F.gross || !F.net || !F.cost}
            unavailableMessage="Requires Gross Value, Discount, Net Value, and Cost Amount."
            option={buildWaterfallOption(bridgeSteps, { currency })}
          />
          <Heatmap
            title={`Gross Margin % — Sales Org × ${sem.d.productGroupDim?.label || 'Category'}`}
            subtitle="Simulated"
            height={224}
            xLabels={gmMatrix.xLabels}
            yLabels={gmMatrix.yLabels}
            data={gmMatrix.data}
            valueFormatter={(v) => `${v.toFixed(1)}%`}
            footerNote={buildMatrixInsight(gmMatrix, { unit: '%', label: 'GM%' })}
            unavailable={!F.org || !F.prodGrp || !F.cost}
            unavailableMessage="Requires Organization, Product Category, Net Value, and Cost Amount."
          />
        </DashboardSection>

        <DashboardSection layout="three">
          <ChartCard
            title="Gross Margin % by Product Category"
            subtitle="%"
            height={216}
            interactive={true}
            empty={gmByCat.length === 0}
            option={buildHorizontalBarOption(gmByCat.map((g) => g.name), gmByCat.map((g) => g.gmPct), { isPercent: true, highlightTop: true })}
            onChartClick={(p) => {
              const item = gmByCat[p.dataIndex];
              if (item) toggleFilter('mat_group', item.name);
            }}
          />
          <ChartCard
            title={`Gross Margin % by ${(sem.d.regionDim || sem.d.channelDim)?.label || 'Region'}`}
            subtitle="%"
            height={216}
            empty={gmByRegion.length === 0}
            option={buildHorizontalBarOption(gmByRegion.map((g) => g.name), gmByRegion.map((g) => g.gmPct), { isPercent: true, color: SAC_THEME.navy })}
          />
          <AnalyticalTable
            title="Customer Margin — Highest & Lowest"
            subtitle="Simulated"
            height={216}
            columns={[
              { key: 'name', label: 'Customer' },
              { key: 'net', label: 'Net Rev', align: 'right', numeric: true, render: (v) => fmtCompactCurrency(v, currency) },
              { key: 'gmPct', label: 'GM %', align: 'right', numeric: true, render: renderGmBadge },
            ]}
            rows={custMargin.slice(0, 6)}
            unavailable={!F.cust || !F.cost}
            unavailableMessage="Requires Customer and Cost Amount."
          />
        </DashboardSection>
      </>
    );
  };

  const renderReturnsTargetPage = () => {
    const byStatus = aggregateBy(F.status, F.net);

    return (
      <>
        <KPIGrid count={6}>
          <KPICard title="Returns Value" unavailable={!sem.m.returnsMeasure} unavailableHint="Not in sample AM" />
          <KPICard title="Returns %" unavailable={!sem.m.returnsMeasure} unavailableHint="Not in sample AM" />
          <KPICard title="Credit Memo Value" unavailable={!sem.m.creditMemoMeasure} unavailableHint="Not in sample AM" />
          <KPICard title="Credit Memo %" unavailable={!sem.m.creditMemoMeasure} unavailableHint="Not in sample AM" />
          <KPICard title="Revenue Target" unavailable={!sem.m.targetMeasure} unavailableHint="No target cube" />
          <KPICard title="Cancelled Orders" value={fmtNumber(totals.cancelledRows.length)} comparison={`of ${rows.length} lines`} delta={rows.length > 0 ? fmtSignedPercent((totals.cancelledRows.length / rows.length) * 100) : '0.0%'} tone={totals.cancelledRows.length > 0 ? 'negative' : 'positive'} unavailable={!F.status} />
        </KPIGrid>

        <DashboardSection layout="three">
          <ChartCard
            title="Returns & Credit Memos by Month"
            height={220}
            unavailable={!sem.m.returnsMeasure && !sem.m.creditMemoMeasure}
            unavailableMessage="Sample AM does not contain billing type RE (Returns) or G2 (Credit Memo) value measures."
          />
          <ChartCard
            title="Order Value by Fulfillment Status"
            subtitle={`${currency} | Available`}
            height={220}
            interactive={true}
            empty={byStatus.length === 0}
            unavailable={!F.status}
            unavailableMessage="Requires Order Status dimension."
            option={buildHorizontalBarOption(byStatus.map((s) => s.name), byStatus.map((s) => s.value), { currency, highlightTop: true })}
            onChartClick={(p) => {
              const item = byStatus[p.dataIndex];
              if (item) toggleFilter('billing_type', item.name);
            }}
          />
          <ChartCard
            title="Actual vs Target by Sales Org"
            height={220}
            unavailable={!sem.m.targetMeasure}
            unavailableMessage="No Sales Target / Plan measure exists in SALES_ORDERS_AM. Add an actual-vs-target cube to enable attainment tracking."
          />
        </DashboardSection>

        <DashboardSection layout="half">
          <ChartCard
            title="Target Attainment % — Sales Org × Division"
            height={210}
            unavailable={!sem.m.targetMeasure}
            unavailableMessage="Requires a Target / Quota measure aligned by Sales Organization and Division."
          />
          <ChartCard
            title="Monthly Actual vs Target"
            height={210}
            unavailable={!sem.m.targetMeasure}
            unavailableMessage="Requires monthly Target / Plan values. No fake target curve is fabricated in Demo Mode."
          />
        </DashboardSection>
      </>
    );
  };

  const renderBillingDetailPage = () => {
    const statusMap = F.status ? groupRowsBy(rows, F.status) : new Map();
    const statusRows = Array.from(statusMap.entries()).map(([status, bucket]) => ({
      status,
      docs: F.doc ? countDistinct(bucket, F.doc) : bucket.length,
      inScope: String(status).toLowerCase() === 'cancelled' ? 0 : (F.doc ? countDistinct(bucket, F.doc) : bucket.length),
      net: sumField(bucket, F.net),
    }));
    const inScopeNet = statusRows.filter((s) => s.status.toLowerCase() !== 'cancelled').reduce((a, b) => a + b.net, 0);
    const totalRawNet = sumField(rows, F.net);

    statusRows.push({
      status: 'Total (All)',
      docs: statusRows.reduce((a, b) => a + b.docs, 0),
      inScope: statusRows.reduce((a, b) => a + b.inScope, 0),
      net: totalRawNet,
      __isTotal: true,
    });

    const detailCols = [
      { key: F.doc || 'SalesOrder', label: 'Order / Doc' },
      F.docItem && { key: F.docItem, label: 'Item' },
      F.status && {
        key: F.status,
        label: 'Status',
        render: (v) => {
          const low = String(v).toLowerCase();
          const cls = low === 'cancelled' ? 'neg' : (low === 'open' || low === 'in fulfillment') ? 'warn' : 'pos';
          return <span className={`sac-cond-badge ${cls}`}>{v}</span>;
        },
      },
      F.date && { key: F.date, label: 'Date' },
      F.org && { key: F.org, label: 'S.Org' },
      F.cust && { key: F.cust, label: 'Customer', maxWidth: '115px' },
      F.prod && { key: F.prod, label: 'Product', maxWidth: '115px' },
      F.qty && { key: F.qty, label: 'Qty', align: 'right', numeric: true, render: (v) => fmtNumber(v) },
      F.uom && { key: F.uom, label: 'UoM' },
      F.net && { key: F.net, label: `Net (${currency})`, align: 'right', numeric: true, render: (v) => fmtNumber(v, 2) },
    ].filter(Boolean);

    return (
      <>
        <KPIGrid count={6}>
          <KPICard title="Total Documents" value={fmtNumber(totals.docs)} comparison="All statuses" unavailable={!F.doc} />
          <KPICard title="In Reporting Scope" value={fmtNumber(statusRows.filter((s) => !s.__isTotal && s.status.toLowerCase() !== 'cancelled').reduce((a, b) => a + b.inScope, 0))} comparison="Excl. cancelled" tone="positive" />
          <KPICard title="Cancelled Lines" value={fmtNumber(totals.cancelledRows.length)} comparison="Flagged for audit" delta={rows.length > 0 ? fmtSignedPercent((totals.cancelledRows.length / rows.length) * 100) : '0.0%'} tone={totals.cancelledRows.length > 0 ? 'negative' : 'positive'} unavailable={!F.status} />
          <KPICard title="Open / Fulfillment" value={fmtNumber(totals.openRows.length)} comparison="Pending completion" tone="neutral" unavailable={!F.status} />
          <KPICard title="In-Scope Net Value" value={fmtCompactCurrency(inScopeNet, currency)} unit={currency} comparison="Active orders" />
          <KPICard title="Reconciled Net (In-Scope)" value={fmtCompactCurrency(snapshot.net, currency)} unit={currency} comparison={`Excl. ${fmtCompactCurrency(snapshot.cancelledNet, currency)} cancel`} delta={`diff ${reconAudit.maxDiff.toFixed(2)}`} tone={reconAudit.allBalanced ? 'positive' : 'negative'} historicalValues={monthly.net} />
        </KPIGrid>

        <DashboardSection layout="narrow-left">
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <AnalyticalTable
              title={`Summary by ${sem.d.statusDim?.label || 'Status'}`}
              subtitle={currency}
              height={232}
              headerTone="blue"
              columns={[
                { key: 'status', label: 'Status' },
                { key: 'docs', label: 'Docs', align: 'right', numeric: true },
                { key: 'inScope', label: 'In Scope', align: 'right', numeric: true },
                { key: 'net', label: `Net (${currency})`, align: 'right', numeric: true, render: (v) => fmtNumber(v, 0) },
              ]}
              rows={statusRows}
            />
            <div className="sac-recon-box">
              <div className="sac-recon-title">
                Reconciliation Audit ({reconAudit.allBalanced ? 'ALL BALANCED' : 'CHECK'})
              </div>
              <div className="sac-recon-row">
                <span>Raw simulated total (incl. cancelled)</span>
                <strong>{fmtNumber(snapshot.rawNet, 2)}</strong>
              </div>
              <div className="sac-recon-row">
                <span>Less: Cancelled (excluded from scope)</span>
                <strong style={{ color: SAC_THEME.negative }}>-{fmtNumber(snapshot.cancelledNet, 2)}</strong>
              </div>
              <div className="sac-recon-row diff">
                <span>In-Scope Dashboard Net Revenue</span>
                <strong style={{ color: SAC_THEME.positive }}>{fmtNumber(snapshot.net, 2)}</strong>
              </div>
              <div className="sac-recon-row" style={{ fontSize: '0.63rem', color: SAC_THEME.muted, marginTop: '2px' }}>
                <span>Data Quality: <strong style={{ color: qualityProfile.status === 'Healthy' ? SAC_THEME.positive : SAC_THEME.warning }}>{qualityProfile.status} ({qualityProfile.score}/100)</strong></span>
                <span>{qualityProfile.duplicateKeys} dupes · {qualityProfile.missingCells} nulls</span>
              </div>
              <div className="sac-recon-row" style={{ fontSize: '0.63rem', color: SAC_THEME.muted }}>
                <span>{reconAudit.checks.length} cross-dimensional checks</span>
                <strong style={{ color: reconAudit.allBalanced ? SAC_THEME.positive : SAC_THEME.negative }}>
                  max diff {reconAudit.maxDiff.toFixed(2)}
                </strong>
              </div>
            </div>
          </div>

          <AnalyticalTable
            title="Order / Billing Document Item Detail"
            subtitle={`${rows.length} row(s)`}
            height={338}
            headerTone="navy"
            searchable={true}
            exportable={true}
            pageSize={15}
            exportName={`${classifiedModel?.model_id || 'sales'}_simulated_detail.csv`}
            columns={detailCols}
            rows={rows}
          />
        </DashboardSection>
      </>
    );
  };

  const renderActivePage = () => {
    switch (activePageId) {
      case 'executive': return renderExecutivePage();
      case 'trend': return renderTrendPage();
      case 'sales_area': return renderSalesAreaPage();
      case 'sales_team': return renderSalesTeamPage();
      case 'customers': return renderCustomersPage();
      case 'retention': return renderRetentionPage();
      case 'products': return renderProductsPage();
      case 'margin': return renderMarginPage();
      case 'returns_target': return renderReturnsTargetPage();
      case 'billing_detail': return renderBillingDetailPage();
      default: return renderExecutivePage();
    }
  };

  const blueprintWidgets = wireframeData?.story?.pages?.[0]?.widgets || [];
  const blueprintKpis = wireframeData?.story?.kpis || [];

  return (
    <div className="sac-shell">
      <DashboardHeader
        pageTitle={activePage.title}
        currency={currency}
        modelId={classifiedModel?.model_id || 'SALES_ORDERS_AM'}
        isDemo={true}
        onBackToWorkflow={onBackToWorkflow}
        onToggleBlueprint={() => setShowBlueprint((v) => !v)}
        showBlueprint={showBlueprint}
        onExportJson={onExportJson}
      />

      <DashboardNavigation
        pages={SAC_DASHBOARD_PAGES}
        activePageId={activePageId}
        onSelectPage={setActivePageId}
        updatedLabel={updatedLabel}
      />

      <div className="sac-workspace-row">
        <div className="sac-canvas">
          <div className="sac-page-heading-bar">
            <h1 className="sac-page-title">{activePage.title}</h1>
            <span className="sac-page-subtitle">
              {classifiedModel?.display_name || classifiedModel?.model_id || 'Sales Orders AM'} • {rows.length} of {allRows.length} simulated rows • SAC-compatible widgets
            </span>
          </div>

          <GlobalFilterBar
            slots={filterSlots}
            activeFilters={activeFilters}
            onChangeFilter={handleSetFilter}
            onClearFilters={handleClearFilters}
            filteredCount={rows.length}
            totalCount={allRows.length}
          />

          <div className="sac-page-content" key={activePageId}>
            {renderActivePage()}
          </div>

          <DashboardFooter
            pageNum={activePage.pageNum}
            totalPages={SAC_DASHBOARD_PAGES.length}
            rowCount={rows.length}
            llmRowsSent={kpiResponse?.llm_isolation?.data_rows_sent_to_llm ?? 0}
            generationSource={kpiResponse?.generation_source || 'metadata_fallback'}
          />
        </div>

        {showBlueprint && wireframeData?.blueprint && (
          <BlueprintViewer blueprint={wireframeData.blueprint} onClose={() => setShowBlueprint(false)} />
        )}
        {showBlueprint && !wireframeData?.blueprint && (
          <BlueprintSidebar widgets={blueprintWidgets} kpis={blueprintKpis} />
        )}
      </div>
    </div>
  );
};

export default SacSalesDashboard;
