import { useState, useMemo } from 'react';
import { Download, ArrowUpDown, ArrowUp, ArrowDown, X, ChevronLeft, ChevronRight } from 'lucide-react';

const AnalyticalTable = ({
  title,
  subtitle = '',
  columns = [],
  rows = [],
  height = 230,
  searchable = false,
  exportable = false,
  exportName = 'export.csv',
  headerTone = 'blue', // blue | navy
  footerSummary = null,
  emptyMessage = 'No records match the active filters.',
  unavailable = false,
  unavailableMessage = '',
  pageSize = 0, // 0 = show all rows (compact summary tables); > 0 enables pagination
  headerExtra = null,
}) => {
  const [search, setSearch] = useState('');
  const [sortCol, setSortCol] = useState(null);
  const [sortDir, setSortDir] = useState('asc');
  const [page, setPage] = useState(0);

  const regularRows = useMemo(() => rows.filter((r) => !r.__isTotal), [rows]);
  const totalRows = useMemo(() => rows.filter((r) => r.__isTotal), [rows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const base = !q
      ? regularRows
      : regularRows.filter((r) =>
          columns.some((c) => String(r?.[c.key] ?? '').toLowerCase().includes(q))
        );
    if (!sortCol) return base;
    return [...base].sort((a, b) => {
      const av = a?.[sortCol];
      const bv = b?.[sortCol];
      const an = Number(av);
      const bn = Number(bv);
      const cmp = Number.isFinite(an) && Number.isFinite(bn) && av !== '' && bv !== ''
        ? an - bn
        : String(av ?? '').localeCompare(String(bv ?? ''));
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [regularRows, columns, search, sortCol, sortDir]);

  const usePagination = pageSize > 0 && filtered.length > pageSize;
  const pageCount = usePagination ? Math.ceil(filtered.length / pageSize) : 1;
  const safePage = Math.min(page, Math.max(0, pageCount - 1));
  const pagedRows = usePagination
    ? filtered.slice(safePage * pageSize, (safePage + 1) * pageSize)
    : filtered;
  const displayRows = [...pagedRows, ...totalRows];

  const handleSort = (colKey) => {
    if (sortCol === colKey) {
      if (sortDir === 'asc') setSortDir('desc');
      else {
        setSortCol(null);
        setSortDir('asc');
      }
    } else {
      setSortCol(colKey);
      setSortDir('asc');
    }
    setPage(0);
  };

  const handleExport = () => {
    const header = columns.map((c) => `"${c.label}"`).join(',');
    const body = [...filtered, ...totalRows].map((r) =>
      columns.map((c) => `"${String(r?.[c.key] ?? '').replace(/"/g, '""')}"`).join(',')
    );
    const csv = [header, ...body].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = exportName;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <article className="sac-card">
      <div className="sac-card-header">
        <h3 className="sac-card-title" title={title}>{title}</h3>
        <div className="sac-card-header-right">
          {searchable && !unavailable && (
            <div className="sac-search-wrap">
              <input
                type="text"
                aria-label={`Search ${title}`}
                className="sac-table-search"
                placeholder="Search document, customer, product…"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(0);
                }}
              />
              {search && (
                <button
                  type="button"
                  className="sac-search-clear"
                  onClick={() => { setSearch(''); setPage(0); }}
                  aria-label="Clear table search"
                >
                  <X size={10} />
                </button>
              )}
            </div>
          )}
          {subtitle && <span className="sac-card-subtitle">{subtitle}</span>}
          {exportable && !unavailable && filtered.length > 0 && (
            <button type="button" className="sac-table-export" onClick={handleExport} title="Export visible rows to CSV">
              <Download size={11} /> CSV
            </button>
          )}
          {headerExtra}
        </div>
      </div>

      <div className="sac-card-body sac-table-scroll" style={{ height: `${height}px` }}>
        {unavailable ? (
          <div className="sac-unavailable-box">
            <div>
              <div className="sac-unavailable-title">Metadata Not Available in Model</div>
              <div className="sac-unavailable-desc">{unavailableMessage}</div>
            </div>
          </div>
        ) : filtered.length === 0 ? (
          <div className="sac-empty-box">{emptyMessage}</div>
        ) : (
          <table className={`sac-table header-${headerTone}`}>
            <thead>
              <tr>
                {columns.map((col) => {
                  const isSorted = sortCol === col.key;
                  return (
                    <th
                      key={col.key}
                      style={{ textAlign: col.align || 'left', width: col.width }}
                      aria-sort={isSorted ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                    >
                      <button
                        type="button"
                        className="sac-th-sort-btn"
                        style={{ justifyContent: col.align === 'right' ? 'flex-end' : 'flex-start' }}
                        onClick={() => handleSort(col.key)}
                        title={`Sort by ${col.label}`}
                      >
                        <span>{col.label}</span>
                        {isSorted ? (
                          sortDir === 'asc' ? <ArrowUp size={10} aria-hidden="true" /> : <ArrowDown size={10} aria-hidden="true" />
                        ) : (
                          <ArrowUpDown size={10} style={{ opacity: 0.4 }} aria-hidden="true" />
                        )}
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {displayRows.map((row, idx) => (
                <tr key={idx} className={row.__isTotal ? 'sac-total-row' : (idx % 2 === 1 ? 'sac-zebra' : '')}>
                  {columns.map((col) => {
                    const val = row?.[col.key];
                    const rendered = col.render ? col.render(val, row) : (val ?? '—');
                    return (
                      <td
                        key={col.key}
                        style={{
                          textAlign: col.align || 'left',
                          fontVariantNumeric: col.numeric ? 'tabular-nums' : undefined,
                          whiteSpace: col.wrap ? 'normal' : 'nowrap',
                          maxWidth: col.maxWidth,
                          overflow: col.maxWidth ? 'hidden' : undefined,
                          textOverflow: col.maxWidth ? 'ellipsis' : undefined,
                        }}
                        title={typeof val === 'string' && col.maxWidth ? val : undefined}
                      >
                        {rendered}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {(usePagination || footerSummary) && (
        <div className="sac-table-footer">
          <span className="sac-card-footnote">
            {footerSummary || (
              usePagination
                ? `Showing ${safePage * pageSize + 1}–${Math.min((safePage + 1) * pageSize, filtered.length)} of ${filtered.length}`
                : ''
            )}
          </span>
          {usePagination && (
            <div className="sac-pagination">
              <button
                type="button"
                className="sac-page-btn"
                disabled={safePage === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                aria-label="Previous page"
              >
                <ChevronLeft size={12} />
              </button>
              <span className="sac-page-info">{safePage + 1} / {pageCount}</span>
              <button
                type="button"
                className="sac-page-btn"
                disabled={safePage >= pageCount - 1}
                onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
                aria-label="Next page"
              >
                <ChevronRight size={12} />
              </button>
            </div>
          )}
        </div>
      )}
    </article>
  );
};

export default AnalyticalTable;
