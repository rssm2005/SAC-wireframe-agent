import { useState } from 'react';
import { ChevronDown, ChevronUp, X, RotateCcw, Filter } from 'lucide-react';
import FilterDropdown from './FilterDropdown';

const isFilterActive = (val) => (Array.isArray(val) ? val.length > 0 : Boolean(val && val !== 'ALL'));

const formatFilterChipValue = (val) => {
  if (Array.isArray(val)) return val.length <= 2 ? val.join(', ') : `${val.length} selected`;
  return String(val);
};

const GlobalFilterBar = ({
  slots = [],
  activeFilters = {},
  onChangeFilter,
  onClearFilters,
  filteredCount = null,
  totalCount = null,
}) => {
  const [expanded, setExpanded] = useState(true);

  const activeEntries = Object.entries(activeFilters)
    .filter(([, val]) => isFilterActive(val))
    .map(([id, val]) => {
      const slot = slots.find((s) => s.id === id);
      return { id, label: slot?.altLabel || slot?.label || id, val };
    });

  const activeCount = activeEntries.length;
  const visibleSlots = expanded ? slots : slots.slice(0, 9);

  return (
    <section className="sac-filter-container" aria-label="Global Dashboard Filters">
      <div className="sac-filter-main-row">
        <div className="sac-filter-grid">
          {visibleSlots.map((slot, idx) => {
            const isAvailable = Boolean(slot.field) && slot.options.length > 0;
            const val = activeFilters[slot.id] || 'ALL';
            const displayLabel = slot.altLabel || slot.label;
            const colInRow = idx % 9;

            return (
              <FilterDropdown
                key={slot.id}
                label={displayLabel}
                options={slot.options}
                value={val}
                disabled={!isAvailable}
                disabledTooltip={`${slot.label} dimension not available in selected analytical model`}
                fieldHint={slot.field || ''}
                alignRight={colInRow >= 6}
                onChange={(nextVal) => onChangeFilter(slot.id, nextVal)}
              />
            );
          })}
        </div>

        <div className="sac-filter-actions">
          {activeCount > 0 && (
            <button
              type="button"
              className="sac-filter-clear"
              onClick={onClearFilters}
              title={`Reset all ${activeCount} active filter(s)`}
            >
              <RotateCcw size={10} /> Reset ({activeCount})
            </button>
          )}
          <button
            type="button"
            className="sac-filter-toggle"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            title={expanded ? 'Collapse second filter row' : 'Expand all enterprise filters'}
          >
            {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </button>
        </div>
      </div>

      {/* Compact Active Filter Breadcrumb Strip */}
      {activeCount > 0 && (
        <div className="sac-active-filters-strip" role="status" aria-live="polite">
          <span className="sac-active-filters-label">
            <Filter size={10} aria-hidden="true" /> Active Filters ({activeCount}):
          </span>
          <div className="sac-active-chips">
            <button type="button" className="sac-crumb-root" onClick={onClearFilters}>
              All Data
            </button>
            {activeEntries.map((entry) => (
              <span key={entry.id} className="sac-active-chip-wrap">
                <span className="sac-crumb-sep" aria-hidden="true">›</span>
                <span className="sac-active-chip">
                  <span className="sac-chip-key">{entry.label}:</span> <strong>{formatFilterChipValue(entry.val)}</strong>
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
              Showing <strong>{filteredCount}</strong> of {totalCount} simulated rows
            </span>
          )}
        </div>
      )}
    </section>
  );
};

export default GlobalFilterBar;
