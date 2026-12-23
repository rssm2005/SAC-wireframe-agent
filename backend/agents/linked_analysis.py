"""
Phase 4 Global Linked Analysis Resolver.

Validates cross-component linking across EVERY Gemini-generated dashboard:
  - Ensures selectable_dimensions exist in the component's source model.
  - Validates linked_dimension_mappings (type & business-meaning compatibility).
  - Never links unrelated components that lack a valid mapped dimension.
  - Populates cross_filter_compatibility lists so React executes strictly
    backend-validated interactions without inventing unsupported relationships.
"""

from __future__ import annotations

from typing import Any, Dict, List, Set

from agents.classifier import ClassifiedModel, DimensionCategory


def _dim_lookup(model: ClassifiedModel) -> Dict[str, Any]:
    return {
        f.technical_name: f
        for f in (model.dimensions + model.time_dimensions)
        if not f.is_hidden
    }


def _compatible_pair(src_field: Any, tgt_field: Any) -> bool:
    if src_field.technical_name == tgt_field.technical_name:
        return True
    # Compatible only when same data type AND same non-OTHER business category
    if src_field.data_type != tgt_field.data_type:
        return False
    sc = src_field.dimension_category or DimensionCategory.OTHER
    tc = tgt_field.dimension_category or DimensionCategory.OTHER
    if sc == DimensionCategory.OTHER or tc == DimensionCategory.OTHER:
        return False
    # Do not link different time granularities (e.g. Year vs YearMonth) blindly
    if sc == DimensionCategory.TIME and tc == DimensionCategory.TIME:
        return src_field.technical_name == tgt_field.technical_name
    return sc == tc


def resolve_linked_analysis(
    kpis: List[Any],
    sections: List[Any],
    models_by_id: Dict[str, ClassifiedModel],
) -> Dict[str, Any]:
    """
    Validates & enriches linked analysis metadata on every KPI and section
    component in place, returning a dashboard-level Linked Analysis summary.
    """
    all_comps = [*kpis, *[c for s in sections for c in s.components]]
    dim_maps: Dict[str, Dict[str, Any]] = {mid: _dim_lookup(m) for mid, m in models_by_id.items()}

    # 1. Populate valid selectable_dimensions per component
    for comp in all_comps:
        dmap = dim_maps.get(comp.source_model_id, {})
        if not getattr(comp, "linked_analysis_enabled", True):
            comp.selectable_dimensions = []
            comp.cross_filter_compatibility = []
            continue

        if comp.component_type == "kpi":
            # KPIs receive filters on any model dimension, never act as dimension emitters
            comp.selectable_dimensions = []
        else:
            raw_sel = list(getattr(comp, "selectable_dimensions", []) or [])
            if not raw_sel:
                raw_sel = list(dict.fromkeys([*comp.dimensions, *comp.row_dimensions, *comp.column_dimensions]))
            comp.selectable_dimensions = [d for d in raw_sel if d in dmap]

        # Validate explicit dimension mappings if Gemini provided them
        raw_map = dict(getattr(comp, "linked_dimension_mappings", {}) or {})
        valid_map: Dict[str, str] = {}
        for k, v in raw_map.items():
            if k in dmap and v in dmap:
                valid_map[k] = v
            elif v in dmap:
                # Allow cross-model alias if target field exists
                valid_map[k] = v
        comp.linked_dimension_mappings = valid_map

    # 2. Compute validated cross_filter_compatibility targets for each emitter component
    all_linkable_dims: Set[str] = set()
    edge_count = 0
    for src in all_comps:
        if not src.selectable_dimensions:
            src.cross_filter_compatibility = []
            continue
        src_dmap = dim_maps.get(src.source_model_id, {})
        targets: List[str] = []
        for tgt in all_comps:
            if tgt.component_id == src.component_id or not getattr(tgt, "linked_analysis_enabled", True):
                continue
            tgt_dmap = dim_maps.get(tgt.source_model_id, {})
            can_link = False
            for sdim_name in src.selectable_dimensions:
                sf = src_dmap.get(sdim_name)
                if not sf:
                    continue
                if sdim_name in tgt_dmap and _compatible_pair(sf, tgt_dmap[sdim_name]):
                    can_link = True
                    all_linkable_dims.add(sdim_name)
                # Check explicit validated mapping
                mapped = tgt.linked_dimension_mappings.get(sdim_name)
                if mapped and mapped in tgt_dmap and _compatible_pair(sf, tgt_dmap[mapped]):
                    can_link = True
                    all_linkable_dims.add(sdim_name)
            if can_link:
                targets.append(tgt.component_id)
                edge_count += 1
        src.cross_filter_compatibility = targets

    return {
        "enabled": edge_count > 0,
        "interaction_group": "global",
        "filter_propagation": "compatible_only",
        "selection_behavior": "multi",
        "linkable_dimensions": sorted(all_linkable_dims),
        "validated_edges": edge_count,
    }
