import { useState, useMemo } from 'react';
import { Download, Search, ArrowUpDown, ArrowUp, ArrowDown, X, ChevronLeft, ChevronRight } from 'lucide-react';

const SEMANTIC_LABEL_MAP = {
  BillingDocument: 'Billing Document',
  BillingDocumentItem: 'Item',
  BillingDocumentType: 'Billing Type',
  BillingDocumentIsCancelled: 'Cancellation Status',
  BillingStatus: 'Billing Status',
  BillingCategory: 'Billing Category',
  BillingDate: 'Billing Date',
  PostingDate: 'Posting Date',
  CreationDate: 'Creation Date',
  SalesOrganization: 'Sales Org',
  DistributionChannel: 'Channel',
  CompanyCode: 'Company Code',
  SalesOffice: 'Sales Office',
  SalesGroup: 'Sales Group',
  ShippingPoint: 'Shipping Point',
  SoldToParty: 'Customer',
  PayerParty: 'Payer Customer',
  ShipToParty: 'Ship-To Customer',
  CustomerGroup: 'Customer Group',
  CustomerRegion: 'Customer Region',
  CustomerCountry: 'Country',
  CustomerIndustry: 'Industry',
  Material: 'Material',
  MaterialDescription: 'Material Description',
  MaterialGroup: 'Material Group',
  ProductCategory: 'Product Category',
  ProductHierarchy: 'Product Hierarchy',
  PaymentTerms: 'Payment Terms',
  TransactionCurrency: 'Currency',
  BillingQuantityUnit: 'UoM',
  BillingQuantity: 'Billed Quantity',
  NetBilledQuantity: 'Net Qty',
  ReturnedQuantity: 'Returned Qty',
  NetAmount: 'Net Amount',
  GrossAmount: 'Gross Amount',
  TaxAmount: 'Tax Amount',
  CostAmount: 'Cost Amount',
  ProfitAmount: 'Profit Amount',
  DiscountAmount: 'Discount Amount',
  FreightAmount: 'Freight Amount',
  GrossMarginPercentage: 'Gross Margin %',
  DiscountPercentage: 'Discount %',
  TaxPercentage: 'Tax %',
  BillingDocumentCount: 'Docs',
  CancelledDocumentCount: 'Cancelled',
  __docs: 'Lines',
  __gmPct: 'GM %',
};

function formatBusinessColumnLabel(raw) {
  if (!raw) return '';
  if (SEMANTIC_LABEL_MAP[raw]) return SEMANTIC_LABEL_MAP[raw];
  return String(raw)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .replace(/\bPct\b/g, '%')
    .replace(/\bQty\b/g, 'Qty')
    .trim();
}

function computeColMinWidth(col, labelText) {
  if (col.minWidth) return col.minWidth;
  const keyLow = String(col.key || '').toLowerCase();
  const lblLen = String(labelText || '').length;
  // Wide descriptions / names
  if (keyLow.includes('description') || keyLow.includes('hierarchy') || keyLow.includes('payer') || keyLow.includes('customer') && !keyLow.includes('country') && !keyLow.includes('group')) {
    return Math.max(155, Math.min(240, lblLen * 8 + 42));
  }
  // Compact flags / units / percentages / line counts
  if (col.compact || keyLow === 'uom' || keyLow.includes('currency') || keyLow.includes('gmpct') || keyLow === '__docs') {
    return Math.max(82, lblLen * 7.5 + 32);
  }
  // Monetary / numeric values
  if (col.numeric) {
    return Math.max(108, lblLen * 7.8 + 36);
  }
  // Dates / IDs / categories
  if (keyLow.includes('date') || keyLow.includes('document')) {
    return Math.max(118, lblLen * 7.8 + 36);
  }
  return Math.max(112, Math.min(200, lblLen * 7.8 + 38));
}

/**
 * Enterprise SAP Analytics Cloud analytical table.
 * - Dark navy sticky header (#12345A) with white semibold business labels (never overlaps!)
 * - Intelligent per-column minimum widths with contained horizontal scrolling for wide tables
 * - Frozen first identifying column on horizontal scroll
 * - Zebra striping, subtle hover, row selection (Linked Analysis), bold pinned Total row
 * - Search, sorting, pagination & CSV export
 */
const FitAnalyticalTable = ({
  title,
  subtitle = '',
  columns = [],
  rows = [],
  height = 280,
  searchable = true,
  exportable = true,
  exportName = 'analytical_table.csv',
  totalRow = null,
  footerNote = '',
  pageSize = 25,
  onRowClick = null,
  selectedRowKey = null,
}) => {
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState(null);
  const [sortAsc, setSortAsc] = useState(false);
  const [page, setPage] = useState(0);

  const normalizedCols = useMemo(
    () =>
      columns.map((c) => {
        const friendly = SEMANTIC_LABEL_MAP[c.key] || c.label || formatBusinessColumnLabel(c.key);
        const minW = computeColMinWidth(c, friendly);
        return { ...c, displayLabel: friendly, minW, techName: c.key };
      }),
    [columns],
  );

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const base = !q
      ? rows
      : rows.filter((r) => normalizedCols.some((c) => String(r[c.key] ?? '').toLowerCase().includes(q)));
    if (!sortKey) return base;
    return [...base].sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      const an = Number(av);
      const bn = Number(bv);
      if (av !== '' && bv !== '' && Number.isFinite(an) && Number.isFinite(bn)) return sortAsc ? an - bn : bn - an;
      return sortAsc ? String(av ?? '').localeCompare(String(bv ?? '')) : String(bv ?? '').localeCompare(String(av ?? ''));
    });
  }, [rows, normalizedCols, search, sortKey, sortAsc]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);
  const pagedRows = useMemo(
    () => filteredRows.slice(safePage * pageSize, (safePage + 1) * pageSize),
    [filteredRows, safePage, pageSize],
  );

  const totalMinWidth = useMemo(
    () => normalizedCols.reduce((sum, c) => sum + c.minW, 0),
    [normalizedCols],
  );

  const handleSort = (key) => {
    setPage(0);
    if (sortKey === key) setSortAsc((v) => !v);
    else {
      setSortKey(key);
      setSortAsc(false);
    }
  };

  const handleExport = () => {
    const hdr = normalizedCols.map((c) => `"${String(c.displayLabel).replace(/"/g, '""')}"`).join(',');
    const lines = filteredRows.map((r) =>
      normalizedCols.map((c) => `"${String(r[c.key] ?? '').replace(/"/g, '""')}"`).join(',')
    );
    const blob = new Blob([[hdr, ...lines].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = exportName;
    a.click();
    URL.revokeObjectURL(url);
  };

  const freezeFirst = normalizedCols.length >= 6;

  return (
    <article className="sac-card" style={{ height: '100%', minWidth: 0, maxWidth: '100%' }}>
      <div className="sac-card-header" style={{ flexWrap: 'wrap', gap: '8px' }}>
        <div style={{ minWidth: 0 }}>
          <h3 className="sac-card-title" title={title}>{title}</h3>
        </div>
        <div className="sac-card-header-right" style={{ flexWrap: 'wrap', gap: '6px' }}>
          {subtitle && <span className="sac-card-subtitle">{subtitle}</span>}
          {searchable && (
            <span className="sac-search-wrap" style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
              <Search size={10} style={{ position: 'absolute', left: '7px', color: '#64748B', pointerEvents: 'none' }} />
              <input
                type="text"
                className="sac-table-search"
                style={{ width: '145px', paddingLeft: '22px' }}
                placeholder="Search table..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(0);
                }}
              />
              {search && (
                <button type="button" className="sac-search-clear" onClick={() => { setSearch(''); setPage(0); }} aria-label="Clear search">
                  <X size={10} />
                </button>
              )}
            </span>
          )}
          {exportable && (
            <button type="button" className="sac-table-export" onClick={handleExport} title="Export CSV">
              <Download size={10} /> CSV
            </button>
          )}
        </div>
      </div>

      {/* Contained scroll wrapper: prevents page-level overflow & prevents header collision */}
      <div
        style={{
          height: `${height}px`,
          overflowY: 'auto',
          overflowX: 'auto',
          width: '100%',
          maxWidth: '100%',
          border: '1px solid #DCE6F1',
          borderRadius: '5px',
          background: '#FFFFFF',
        }}
      >
        <table
          style={{
            width: '100%',
            minWidth: `${totalMinWidth}px`,
            borderCollapse: 'separate',
            borderSpacing: 0,
            fontSize: '0.73rem',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          <thead>
            <tr>
              {normalizedCols.map((c, colIdx) => {
                const isFrozen = freezeFirst && colIdx === 0;
                const isSorted = sortKey === c.key;
                return (
                  <th
                    key={c.key}
                    title={c.techName !== c.displayLabel ? `${c.displayLabel} (${c.techName})` : c.displayLabel}
                    style={{
                      position: 'sticky',
                      top: 0,
                      left: isFrozen ? 0 : undefined,
                      zIndex: isFrozen ? 4 : 2,
                      minWidth: `${c.minW}px`,
                      background: '#12345A',
                      color: '#FFFFFF',
                      borderBottom: '2px solid #0B2545',
                      borderRight: colIdx < normalizedCols.length - 1 ? '1px solid rgba(255,255,255,0.12)' : 'none',
                      padding: 0,
                      textAlign: c.align || (c.numeric ? 'right' : 'left'),
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => handleSort(c.key)}
                      style={{
                        width: '100%',
                        border: 'none',
                        background: 'transparent',
                        color: '#FFFFFF',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: (c.align === 'right' || c.numeric) ? 'flex-end' : 'flex-start',
                        gap: '4px',
                        padding: '8px 10px',
                        fontSize: '0.71rem',
                        fontWeight: 600,
                        lineHeight: 1.25,
                        whiteSpace: 'normal',
                        textAlign: c.align || (c.numeric ? 'right' : 'left'),
                      }}
                    >
                      <span>{c.displayLabel}</span>
                      {isSorted ? (
                        sortAsc ? <ArrowUp size={10} style={{ flexShrink: 0 }} /> : <ArrowDown size={10} style={{ flexShrink: 0 }} />
                      ) : (
                        <ArrowUpDown size={9} style={{ opacity: 0.45, flexShrink: 0 }} />
                      )}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {pagedRows.length === 0 ? (
              <tr>
                <td colSpan={normalizedCols.length} style={{ textAlign: 'center', color: '#64748B', padding: '22px' }}>
                  No matching rows.
                </td>
              </tr>
            ) : (
              pagedRows.map((row, idx) => {
                const rowBg = idx % 2 === 1 ? '#F5F9FD' : '#FFFFFF';
                const isSelected = selectedRowKey && row[normalizedCols[0]?.key] === selectedRowKey;
                return (
                  <tr
                    key={idx}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                    style={{
                      background: isSelected ? '#DCEEFF' : rowBg,
                      cursor: onRowClick ? 'pointer' : 'default',
                      transition: 'background-color 0.12s ease',
                    }}
                    onMouseEnter={(e) => { if (!isSelected) e.currentTarget.style.background = '#EAF3FC'; }}
                    onMouseLeave={(e) => { if (!isSelected) e.currentTarget.style.background = rowBg; }}
                  >
                    {normalizedCols.map((c, colIdx) => {
                      const isFrozen = freezeFirst && colIdx === 0;
                      const raw = row[c.key];
                      const display = c.render ? c.render(raw, row) : (raw ?? '—');
                      return (
                        <td
                          key={c.key}
                          title={typeof raw === 'string' || typeof raw === 'number' ? String(raw) : undefined}
                          style={{
                            position: isFrozen ? 'sticky' : undefined,
                            left: isFrozen ? 0 : undefined,
                            zIndex: isFrozen ? 1 : undefined,
                            background: isFrozen ? (isSelected ? '#DCEEFF' : rowBg) : undefined,
                            padding: '6px 10px',
                            borderBottom: '1px solid #E3ECF5',
                            borderRight: isFrozen ? '1px solid #DCE6F1' : undefined,
                            textAlign: c.align || (c.numeric ? 'right' : 'left'),
                            color: c.numeric ? '#172B45' : '#243B53',
                            fontWeight: isFrozen ? 600 : 400,
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            maxWidth: '280px',
                          }}
                        >
                          {display}
                        </td>
                      );
                    })}
                  </tr>
                );
              })
            )}
          </tbody>
          {totalRow && (
            <tfoot>
              <tr>
                {normalizedCols.map((c, colIdx) => {
                  const isFrozen = freezeFirst && colIdx === 0;
                  const raw = totalRow[c.key];
                  const display = c.render && raw !== undefined ? c.render(raw, totalRow) : (raw ?? '');
                  return (
                    <td
                      key={c.key}
                      style={{
                        position: 'sticky',
                        bottom: 0,
                        left: isFrozen ? 0 : undefined,
                        zIndex: isFrozen ? 4 : 2,
                        background: '#E6F0FA',
                        color: '#12345A',
                        fontWeight: 700,
                        padding: '7px 10px',
                        borderTop: '2px solid #B7CFE7',
                        borderRight: isFrozen ? '1px solid #C8DDF0' : undefined,
                        textAlign: c.align || (c.numeric ? 'right' : 'left'),
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {display}
                    </td>
                  );
                })}
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {/* Pagination & footer row */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px', marginTop: '6px', fontSize: '0.67rem', color: '#64748B' }}>
        <span>{footerNote || `Showing ${pagedRows.length} of ${filteredRows.length} rows`}</span>
        {totalPages > 1 && (
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <button
              type="button"
              disabled={safePage === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              style={{ display: 'inline-flex', alignItems: 'center', border: '1px solid #DCE6F1', background: '#FFFFFF', borderRadius: '4px', padding: '2px 5px', cursor: safePage === 0 ? 'default' : 'pointer', opacity: safePage === 0 ? 0.45 : 1 }}
              aria-label="Previous page"
            >
              <ChevronLeft size={12} />
            </button>
            <span style={{ fontWeight: 600, color: '#12345A' }}>
              Page {safePage + 1} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages - 1}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              style={{ display: 'inline-flex', alignItems: 'center', border: '1px solid #DCE6F1', background: '#FFFFFF', borderRadius: '4px', padding: '2px 5px', cursor: safePage >= totalPages - 1 ? 'default' : 'pointer', opacity: safePage >= totalPages - 1 ? 0.45 : 1 }}
              aria-label="Next page"
            >
              <ChevronRight size={12} />
            </button>
          </div>
        )}
      </div>
    </article>
  );
};

export default FitAnalyticalTable;
