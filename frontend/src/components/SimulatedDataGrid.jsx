import { useState, useMemo } from 'react';
import { ShieldCheck, Table as TableIcon, RefreshCw, ArrowUpDown } from 'lucide-react';

const SimulatedDataGrid = ({ previewData, onRegenerate, loading }) => {
  const [search, setSearch] = useState('');
  const [sortCol, setSortCol] = useState(null);
  const [sortAsc, setSortAsc] = useState(true);

  const columns = useMemo(() => previewData?.columns || [], [previewData]);
  const rows = useMemo(() => previewData?.rows || [], [previewData]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const base = !q
      ? rows
      : rows.filter((row) =>
          columns.some((c) => String(row[c.technical_name] ?? '').toLowerCase().includes(q))
        );
    if (!sortCol) return base;
    return [...base].sort((a, b) => {
      const av = a[sortCol];
      const bv = b[sortCol];
      const an = Number(av);
      const bn = Number(bv);
      if (Number.isFinite(an) && Number.isFinite(bn)) {
        return sortAsc ? an - bn : bn - an;
      }
      return sortAsc
        ? String(av ?? '').localeCompare(String(bv ?? ''))
        : String(bv ?? '').localeCompare(String(av ?? ''));
    });
  }, [rows, columns, search, sortCol, sortAsc]);

  if (!previewData) return null;

  const handleSort = (colName) => {
    if (sortCol === colName) setSortAsc(!sortAsc);
    else {
      setSortCol(colName);
      setSortAsc(true);
    }
  };

  return (
    <div className="demo-card">
      <div className="demo-card-header">
        <div>
          <h3>
            <TableIcon size={18} /> Local Data Preview
            <span className="sim-badge">SIMULATED DATA • {rows.length} RECORDS</span>
          </h3>
          <p className="demo-subtitle">
            Generated locally from extracted schema metadata for visual verification and wireframe cross-filtering.
          </p>
        </div>
        {onRegenerate && (
          <button type="button" className="btn-toggle" onClick={onRegenerate} disabled={loading}>
            <RefreshCw size={15} className={loading ? 'spin' : ''} /> Regenerate Sample
          </button>
        )}
      </div>

      {/* Explicit LLM Isolation Banner */}
      <div className="isolation-banner" style={{ marginBottom: '14px' }}>
        <ShieldCheck size={18} style={{ flexShrink: 0 }} />
        <div>
          <strong>LLM Data Isolation Active:</strong> {previewData.disclaimer || `These ${rows.length} simulated records stay strictly in local preview and are NEVER included in Gemini prompts.`}
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', gap: '12px', flexWrap: 'wrap' }}>
        <input
          type="text"
          className="demo-search"
          style={{ maxWidth: '360px' }}
          placeholder="Search across simulated records..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <span style={{ fontSize: '0.8rem', color: '#64748b' }}>
          Showing <strong>{filteredRows.length}</strong> of {rows.length} simulated rows • {columns.length} columns
        </span>
      </div>

      <div className="demo-table-wrap" style={{ maxHeight: '460px' }}>
        <table className="demo-table">
          <thead>
            <tr>
              <th style={{ width: '44px', textAlign: 'center' }}>#</th>
              {columns.map((c) => (
                <th
                  key={c.technical_name}
                  onClick={() => handleSort(c.technical_name)}
                  style={{
                    cursor: 'pointer',
                    userSelect: 'none',
                    textAlign: c.role === 'measure' ? 'right' : 'left',
                    whiteSpace: 'nowrap',
                  }}
                  title={`Click to sort by ${c.technical_name} (${c.data_type})`}
                >
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    <span>{c.label}</span>
                    <ArrowUpDown size={11} style={{ opacity: sortCol === c.technical_name ? 1 : 0.4 }} />
                  </div>
                  <div style={{ fontSize: '0.64rem', fontWeight: 600, marginTop: '2px', color: c.role === 'measure' ? '#1e40af' : c.role === 'time' ? '#92400e' : '#166534', textTransform: 'uppercase' }}>
                    {c.role}{c.additivity ? ` • ${c.additivity.replace(/_/g, ' ')}` : ''}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filteredRows.map((row, rIdx) => (
              <tr key={rIdx}>
                <td style={{ textAlign: 'center', color: '#94a3b8', fontSize: '0.74rem' }}>{rIdx + 1}</td>
                {columns.map((c) => {
                  const val = row[c.technical_name];
                  const isMeasure = c.role === 'measure';
                  return (
                    <td
                      key={c.technical_name}
                      style={{
                        whiteSpace: 'nowrap',
                        textAlign: isMeasure ? 'right' : 'left',
                        fontVariantNumeric: isMeasure ? 'tabular-nums' : undefined,
                        fontWeight: isMeasure ? 500 : 400,
                        color: isMeasure ? '#0f172a' : '#334155',
                      }}
                    >
                      {val == null
                        ? '—'
                        : isMeasure && Number.isFinite(Number(val))
                          ? Number(val).toLocaleString(undefined, { maximumFractionDigits: 2 })
                          : String(val)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default SimulatedDataGrid;
