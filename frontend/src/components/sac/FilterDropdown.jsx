import { useState, useRef, useEffect } from 'react';
import { ChevronDown, Check, Search, X } from 'lucide-react';

/**
 * Premium Enterprise Multi-Select Filter Dropdown.
 * Supports hover, focus, opened, selected, and disabled states with option
 * search, checkmarks, Select All / Clear actions, and smart overflow alignment.
 */
const FilterDropdown = ({
  label,
  options = [],
  value,              // 'ALL' | string | string[]
  disabled = false,
  disabledTooltip = '',
  fieldHint = '',
  onChange,
  alignRight = false,
}) => {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const wrapperRef = useRef(null);
  const searchInputRef = useRef(null);

  // Normalize selected values into an array
  const selectedArr = Array.isArray(value)
    ? value
    : (value && value !== 'ALL' ? [String(value)] : []);

  const hasSelection = selectedArr.length > 0;
  const showSearch = options.length > 5;

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target)) {
        setOpen(false);
        setSearch('');
      }
    };
    const handleKey = (e) => {
      if (e.key === 'Escape') {
        setOpen(false);
        setSearch('');
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKey);
    const focusTimer = setTimeout(() => {
      if (searchInputRef.current) searchInputRef.current.focus();
    }, 30);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKey);
      clearTimeout(focusTimer);
    };
  }, [open]);

  const filteredOptions = search.trim()
    ? options.filter((opt) => String(opt).toLowerCase().includes(search.trim().toLowerCase()))
    : options;

  const toggleOption = (opt) => {
    const str = String(opt);
    const next = selectedArr.includes(str)
      ? selectedArr.filter((v) => v !== str)
      : [...selectedArr, str];
    onChange(next.length === 0 ? 'ALL' : next);
  };

  const handleSelectAll = () => {
    onChange(options.map(String));
  };

  const handleClear = (e) => {
    if (e) e.stopPropagation();
    onChange('ALL');
  };

  const summaryText = !hasSelection
    ? `All (${options.length})`
    : selectedArr.length === 1
      ? selectedArr[0]
      : `${selectedArr.length} selected`;

  return (
    <div
      ref={wrapperRef}
      className={`sac-fd-wrap ${open ? 'is-open' : ''}`}
    >
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${label}: ${disabled ? 'Not available' : summaryText}`}
        className={`sac-filter-pill ${disabled ? 'unavailable' : ''} ${hasSelection ? 'filtered' : ''} ${open ? 'opened' : ''}`}
        title={disabled ? disabledTooltip : `Filter by ${label}${fieldHint ? ` (${fieldHint})` : ''}`}
        onClick={() => {
          if (disabled) return;
          setOpen((v) => !v);
          setSearch('');
        }}
      >
        {hasSelection && !disabled && <span className="sac-filter-active-dot" aria-hidden="true" />}
        <span className="sac-filter-name">{label}:</span>
        {disabled ? (
          <span className="sac-filter-na">N/A</span>
        ) : (
          <span className={`sac-fd-value ${hasSelection ? 'has-value' : ''}`}>{summaryText}</span>
        )}
        {!disabled && !hasSelection && (
          <ChevronDown size={12} className={`sac-filter-caret ${open ? 'rotated' : ''}`} aria-hidden="true" />
        )}
      </button>

      {!disabled && hasSelection && (
        <button
          type="button"
          className="sac-filter-inline-clear"
          onClick={handleClear}
          aria-label={`Clear ${label} filter`}
          title={`Clear ${label}`}
        >
          <X size={10} />
        </button>
      )}

      {open && !disabled && (
        <div
          className={`sac-fd-menu ${alignRight ? 'align-right' : ''}`}
          role="listbox"
          aria-multiselectable="true"
          aria-label={`${label} options`}
        >
          {showSearch && (
            <div className="sac-fd-search-wrap">
              <Search size={12} className="sac-fd-search-icon" aria-hidden="true" />
              <input
                ref={searchInputRef}
                type="text"
                className="sac-fd-search"
                placeholder={`Search ${label.toLowerCase()}…`}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {search && (
                <button
                  type="button"
                  className="sac-fd-search-clear"
                  onClick={() => setSearch('')}
                  aria-label="Clear search"
                >
                  <X size={10} />
                </button>
              )}
            </div>
          )}

          <div className="sac-fd-actions">
            <button type="button" className="sac-fd-action-btn" onClick={handleSelectAll}>
              Select All ({options.length})
            </button>
            <button
              type="button"
              className="sac-fd-action-btn clear"
              disabled={!hasSelection}
              onClick={handleClear}
            >
              Clear
            </button>
          </div>

          <div className="sac-fd-options">
            {filteredOptions.length === 0 ? (
              <div className="sac-fd-empty">No matching values</div>
            ) : (
              filteredOptions.map((opt) => {
                const str = String(opt);
                const checked = selectedArr.includes(str);
                return (
                  <button
                    key={str}
                    type="button"
                    role="option"
                    aria-selected={checked}
                    className={`sac-fd-option ${checked ? 'selected' : ''}`}
                    onClick={() => toggleOption(str)}
                  >
                    <span className={`sac-fd-check ${checked ? 'checked' : ''}`} aria-hidden="true">
                      {checked && <Check size={10} strokeWidth={3} />}
                    </span>
                    <span className="sac-fd-opt-label" title={str}>{str}</span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default FilterDropdown;
