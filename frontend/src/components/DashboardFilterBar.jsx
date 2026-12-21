import { Filter, X } from 'lucide-react';

const DashboardFilterBar = ({
  filters = [],
  rows = [],
  activeFilters = {},
  onChangeFilter,
  onClearFilters,
  filteredCount = 0,
}) => {
  if (!filters || filters.length === 0) return null;

  const activeCount = Object.values(activeFilters).filter((v) => v && v !== 'ALL').length;

  return (
    <div className="demo-filter-bar">
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.82rem', fontWeight: 600, color: '#0C447C', whiteSpace: 'nowrap' }}>
        <Filter size={15} />
        <span>Interactive Filters</span>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', flex: 1 }}>
        {filters.map((f) => {
          const options = Array.from(
            new Set(rows.map((r) => r?.[f.field]).filter((v) => v !== null && v !== undefined && v !== '').map(String))
          ).sort();
          const current = activeFilters[f.field] || 'ALL';
          return (
            <label key={f.filter_id} className="demo-filter-item">
              <span className="demo-filter-label">{f.label}</span>
              <select
                value={current}
                onChange={(e) => onChangeFilter(f.field, e.target.value)}
                className={`demo-filter-select ${current !== 'ALL' ? 'active' : ''}`}
              >
                <option value="ALL">All ({options.length})</option>
                {options.map((opt) => (
                  <option key={opt} value={opt}>{opt}</option>
                ))}
              </select>
            </label>
          );
        })}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', whiteSpace: 'nowrap' }}>
        <span style={{ fontSize: '0.76rem', color: '#64748b' }}>
          <strong>{filteredCount}</strong> / {rows.length} simulated rows
        </span>
        {activeCount > 0 && (
          <button
            type="button"
            onClick={onClearFilters}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              padding: '4px 10px',
              fontSize: '0.75rem',
              fontWeight: 600,
              borderRadius: '6px',
              background: '#fee2e2',
              color: '#991b1b',
            }}
          >
            <X size={12} /> Clear ({activeCount})
          </button>
        )}
      </div>
    </div>
  );
};

export default DashboardFilterBar;
