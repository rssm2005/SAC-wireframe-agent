import { useState } from 'react';
import { RotateCcw, Filter, X, ChevronDown, ChevronUp } from 'lucide-react';
import FilterDropdown from '../sac/FilterDropdown';

const isFilterActive = (val) => (Array.isArray(val) ? val.length > 0 : Boolean(val && val !== 'ALL'));

const formatChipValue = (val) => {
  if (Array.isArray(val)) return val.length <= 2 ? val.join(', ') : `${val.length} selected`;
  return String(val);
};

/**
 * Dynamically renders ONLY the filters selected by the LLM Designer Blueprint,
 * strictly obeying `filterLayout.columns_desktop` (no fixed 18-slot template,
 * zero N/A placeholders). Adapts responsively to tablet and mobile.
 */
const DynamicLLMFilterBar = ({
  filterSpecs = [],
  filterLayout = null,
  optionsByField = {},
  activeFilters = {},
  onChangeFilter,
  onClearFilters,
  filteredCount = null,
  totalCount = null,
}) => {
  const [expanded, setExpanded] = useState(true);
  const [showMore, setShowMore] = useState(false);

  // Exclude any filter spec that has no real selectable options (never show N/A or empty placeholders!)
  const validSpecs = filterSpecs.filter((f) => (optionsByField[f.field] || []).length > 0);
  if (!validSpecs.length) return null;

  const hasOverflow = validSpecs.length > 6;
  const visibleSpecs = (hasOverflow && !showMore) ? validSpecs.slice(0, 6) : validSpecs;
  const colsD = Math.max(1, Math.min(visibleSpecs.length, filterLayout?.columns_desktop || visibleSpecs.length));
  const colsT = Math.max(1, filterLayout?.columns_tablet || Math.min(2, visibleSpecs.length));
  const colsM = Math.max(1, filterLayout?.columns_mobile || 1);

  const activeEntries = validSpecs
    .filter((f) => isFilterActive(activeFilters[f.filter_id]))
    .map((f) => ({ id: f.filter_id, label: f.businessLabel || f.label, val: activeFilters[f.filter_id] }));

  return (
    <section
      className="sac-filter-container"
      aria-label="LLM-Selected Dashboard Filters"
      style={{
        '--llm-flt-d': colsD,
        '--llm-flt-t': colsT,
        '--llm-flt-m': colsM,
      }}
    >
      <div className="sac-filter-main-row">
        {expanded ? (
          <div className="sac-llm-filter-grid">
            {visibleSpecs.map((spec, idx) => {
              const opts = optionsByField[spec.field] || [];
              const val = activeFilters[spec.filter_id] || 'ALL';
              const colInRow = idx % colsD;
              return (
                <FilterDropdown
                  key={spec.filter_id}
                  label={spec.businessLabel || spec.label}
                  options={opts}
                  value={val}
                  fieldHint={spec.field}
                  alignRight={colInRow >= Math.max(1, colsD - 2)}
                  onChange={(nextVal) => onChangeFilter(spec.filter_id, nextVal)}
                />
              );
            })}
          </div>
        ) : (
          <div style={{ flex: 1, fontSize: '0.72rem', color: '#64748B', padding: '5px 4px' }}>
            {validSpecs.length} dynamic filter(s) collapsed ({activeEntries.length} active)
          </div>
        )}

        <div className="sac-filter-actions">
          {expanded && hasOverflow && (
            <button
              type="button"
              className="sac-filter-clear"
              onClick={() => setShowMore((v) => !v)}
              title={showMore ? 'Show fewer filters' : 'Show remaining filters'}
            >
              {showMore ? 'Less Filters' : `+${validSpecs.length - 6} More`}
            </button>
          )}
          {activeEntries.length > 0 && (
            <button type="button" className="sac-filter-clear" onClick={onClearFilters}>
              <RotateCcw size={10} /> Reset ({activeEntries.length})
            </button>
          )}
          <button
            type="button"
            className="sac-filter-toggle"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            title={expanded ? 'Collapse filters' : 'Expand filters'}
          >
            {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </button>
        </div>
      </div>

      {activeEntries.length > 0 && (
        <div className="sac-active-filters-strip" role="status" aria-live="polite">
          <span className="sac-active-filters-label">
            <Filter size={10} aria-hidden="true" /> Active Filters ({activeEntries.length}):
          </span>
          <div className="sac-active-chips">
            <button type="button" className="sac-crumb-root" onClick={onClearFilters}>All Data</button>
            {activeEntries.map((entry) => (
              <span key={entry.id} className="sac-active-chip-wrap">
                <span className="sac-crumb-sep" aria-hidden="true">›</span>
                <span className="sac-active-chip">
                  <span className="sac-chip-key">{entry.label}:</span> <strong>{formatChipValue(entry.val)}</strong>
                  <button
                    type="button"
                    className="sac-chip-remove"
                    onClick={() => onChangeFilter(entry.id, 'ALL')}
                    aria-label={`Remove ${entry.label} filter`}
                  >
                    <X size={10} />
                  </button>
                </span>
              </span>
            ))}
          </div>
          {filteredCount !== null && totalCount !== null && (
            <span className="sac-active-scope-count">
              Showing <strong>{filteredCount}</strong> of {totalCount} rows
            </span>
          )}
        </div>
      )}
    </section>
  );
};

export default DynamicLLMFilterBar;
