/**
 * Centralized Frontend DashboardInteractionManager for Global Linked Analysis.
 * All charts, donuts, line points, heatmaps, tables, and KPIs share one
 * interaction state and respect backend-validated `linked_dimension_mappings`.
 */

export function toggleLinkedSelection(currentMap = {}, field, value, { multi = true } = {}) {
  if (!field || value === null || value === undefined || value === '') return currentMap;
  const strVal = String(value);
  const existing = Array.isArray(currentMap[field]) ? currentMap[field] : [];
  let nextArr;
  if (existing.includes(strVal)) {
    nextArr = existing.filter((v) => v !== strVal);
  } else {
    nextArr = multi ? [...existing, strVal] : [strVal];
  }
  const next = { ...currentMap };
  if (nextArr.length === 0) {
    delete next[field];
  } else {
    next[field] = nextArr;
  }
  return next;
}

export function clearLinkedField(currentMap = {}, field) {
  const next = { ...currentMap };
  delete next[field];
  return next;
}

export function countLinkedSelections(currentMap = {}) {
  return Object.values(currentMap).reduce((sum, arr) => sum + (Array.isArray(arr) ? arr.length : 0), 0);
}

/**
 * Filters rows for a target component using ONLY fields that exist in that
 * component's data (or via explicit `linked_dimension_mappings`).
 * Incompatible components remain unaffected.
 */
export function filterRowsByLinkedSelections(rows = [], selections = {}, comp = null) {
  const entries = Object.entries(selections).filter(([, vals]) => Array.isArray(vals) && vals.length > 0);
  if (!entries.length || !rows.length) return rows;
  if (comp && comp.linked_analysis_enabled === false) return rows;

  const sampleRow = rows[0] || {};
  const mappings = comp?.linked_dimension_mappings || {};

  return rows.filter((r) =>
    entries.every(([field, vals]) => {
      const targetField = field in sampleRow ? field : (mappings[field] in sampleRow ? mappings[field] : null);
      if (!targetField) return true; // Incompatible dimension — do not filter blindly!
      return vals.includes(String(r?.[targetField] ?? ''));
    }),
  );
}
