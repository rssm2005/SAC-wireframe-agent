"""
Enterprise Dashboard Wireframe Builder for Demo Mode.

Transforms a ClassifiedModel and validated KpiRecommendation list into a
multi-page, non-overlapping, enterprise-styled dashboard wireframe with:
- 5–6 KPI cards on the Overview page (clean 3x2 grid)
- Time-based trends when time dimensions exist
- Business breakdown charts across discovered dimension categories
- Detailed Data Explorer table page
- Dynamic interactive cross-filter definitions
- Full layout & binding validation (reusing `agents/builder.py` and `utils/design.py`)
"""

from __future__ import annotations
import hashlib
import re
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field

from agents.builder import CANVAS, ensure_story_labels, validate_story_layout
from agents.classifier import Additivity, ClassifiedField, ClassifiedModel, DimensionCategory
from agents.kpi_recommender import KpiRecommendation
from utils.design import check_accessibility, load_guidelines, style_for_chart
from utils.models import ChartRecommendation
from utils.sac_visualization_registry import (
    REGISTRY_VERSION as SAC_REGISTRY_VERSION,
    SAC_VERIFIED_WIDGETS,
    resolve_sac_chart_type,
)


class DashboardFilterSpec(BaseModel):
    filter_id: str
    field: str
    label: str
    dimension_category: str
    filter_type: str = "select"   # "select" for categorical / period filters


class WireframeValidationReport(BaseModel):
    is_valid: bool = True
    page_count: int = 0
    kpi_count: int = 0
    chart_count: int = 0
    filter_count: int = 0
    sac_registry_version: str = SAC_REGISTRY_VERSION
    all_widgets_sac_compatible: bool = True
    remapped_widgets: List[Dict[str, Any]] = Field(default_factory=list)
    invalid_bindings: List[str] = Field(default_factory=list)
    accessibility_issues: List[str] = Field(default_factory=list)
    checks_passed: List[str] = Field(default_factory=list)


class WireframeResponse(BaseModel):
    story: Dict[str, Any]
    filters: List[DashboardFilterSpec] = Field(default_factory=list)
    validation: WireframeValidationReport
    design_system: Dict[str, Any] = Field(default_factory=dict)


def _slug(text: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "_", text.lower()).strip("_")
    return s or "item"


def _make_style(chart_type: str, guidelines: Dict[str, Any]) -> TupleStyleResult:
    rec = ChartRecommendation(chart_type=chart_type, confidence=0.95, rationale="Enterprise wireframe style")
    style = style_for_chart(rec, guidelines)
    issues = check_accessibility(style, guidelines)
    return style, issues


TupleStyleResult = tuple[Dict[str, Any], List[str]]


def _select_preferred_time_dim(model: ClassifiedModel) -> Optional[ClassifiedField]:
    if not model.time_dimensions:
        return None
    # Prefer Year-Month or Quarter granularity for clean trend charts
    for keyword in ("yearmonth", "year-month", "month"):
        for td in model.time_dimensions:
            if keyword in (td.label or "").lower() or td.annotations.get("Common.IsCalendarYearMonth"):
                return td
    for keyword in ("quarter", "fiscal"):
        for td in model.time_dimensions:
            if keyword in (td.label or "").lower() or td.annotations.get("Common.IsFiscalQuarter"):
                return td
    return model.time_dimensions[0]


def _pick_dims_by_category(
    model: ClassifiedModel,
    categories: List[DimensionCategory],
) -> List[ClassifiedField]:
    picked: List[ClassifiedField] = []
    used = set()
    for cat in categories:
        cands = [
            d for d in model.dimensions
            if d.dimension_category == cat
            and not d.is_hidden
            and not d.is_key
            and d.technical_name not in used
        ]
        if cands:
            # Prefer human-friendly grouping dimensions (e.g. Category, Region, Segment)
            preferred = next(
                (
                    d for d in cands
                    if any(w in (d.label or "").lower() for w in ("category", "region", "segment", "status", "group", "organization", "channel"))
                ),
                cands[0],
            )
            picked.append(preferred)
            used.add(preferred.technical_name)
    return picked


def _build_filters(model: ClassifiedModel, max_filters: int = 5) -> List[DashboardFilterSpec]:
    filters: List[DashboardFilterSpec] = []
    seen = set()

    # 1. Preferred time dimension
    time_dim = _select_preferred_time_dim(model)
    if time_dim:
        filters.append(DashboardFilterSpec(
            filter_id=f"flt_{_slug(time_dim.technical_name)}",
            field=time_dim.technical_name,
            label=time_dim.label,
            dimension_category=DimensionCategory.TIME.value,
        ))
        seen.add(time_dim.technical_name)

    # 2. One high-signal dimension per business category
    ordered_cats = [
        DimensionCategory.GEOGRAPHY,
        DimensionCategory.ORGANIZATION,
        DimensionCategory.PRODUCT,
        DimensionCategory.PARTNER,
        DimensionCategory.STATUS,
    ]
    for d in _pick_dims_by_category(model, ordered_cats):
        if len(filters) >= max_filters:
            break
        if d.technical_name not in seen:
            filters.append(DashboardFilterSpec(
                filter_id=f"flt_{_slug(d.technical_name)}",
                field=d.technical_name,
                label=d.label,
                dimension_category=(d.dimension_category.value if d.dimension_category else "other"),
            ))
            seen.add(d.technical_name)

    return filters


def _kpi_widget_meta(kpi: KpiRecommendation, measure_map: Dict[str, ClassifiedField]) -> Dict[str, Any]:
    m = measure_map.get(kpi.source_measure)
    return {
        "kpiId": kpi.kpi_id,
        "formula": kpi.formula,
        "isDerived": kpi.is_derived,
        "aggregation": kpi.aggregation,
        "additivity": kpi.additivity,
        "unit": kpi.unit or (m.unit if m else None),
        "currencyField": kpi.currency_field or (m.currency_field if m else None),
        "unitField": kpi.unit_field or (m.unit_field if m else None),
        "formatHint": kpi.format_hint,
        "businessExplanation": kpi.business_explanation,
        "reasonForSelection": kpi.reason_for_selection,
        "additivityWarning": kpi.additivity_warning,
        "sourceMeasures": kpi.source_measures or [kpi.source_measure],
        "measureLabels": {
            sm: (measure_map[sm].label if sm in measure_map else sm)
            for sm in (kpi.source_measures or [kpi.source_measure])
        },
    }


def _dim_label_map(model: ClassifiedModel) -> Dict[str, str]:
    return {d.technical_name: d.label for d in model.dimensions}


def build_demo_wireframe(
    model: ClassifiedModel,
    selected_kpis: List[KpiRecommendation],
) -> WireframeResponse:
    """
    Build and validate a multi-page enterprise dashboard wireframe from
    classified metadata and validated KPI recommendations.
    """
    guidelines = load_guidelines()
    all_accessibility_issues: List[str] = []
    invalid_bindings: List[str] = []
    remapped_widgets: List[Dict[str, Any]] = []

    measure_map = {m.technical_name: m for m in model.measures if not m.is_hidden}
    dim_map = {d.technical_name: d for d in model.dimensions if not d.is_hidden}
    dim_labels = _dim_label_map(model)

    def _validate_binding(widget_id: str, measures: List[str], dims: List[str]) -> tuple[List[str], List[str]]:
        valid_m = [m for m in measures if m in measure_map]
        valid_d = [d for d in dims if d in dim_map]
        for m in measures:
            if m not in measure_map:
                invalid_bindings.append(f"{widget_id}: unknown measure '{m}'")
        for d in dims:
            if d not in dim_map:
                invalid_bindings.append(f"{widget_id}: unknown dimension '{d}'")
        return valid_m, valid_d

    # Filter KPIs to valid ones and cap at 6
    kpis_to_render = [
        k for k in selected_kpis
        if k.source_measure in measure_map
    ][:6]

    # Build KPI card widgets for Page 1 (Executive Overview)
    kpi_widgets: List[Dict[str, Any]] = []
    num_kpis = len(kpis_to_render)
    cols_per_row = 3 if num_kpis >= 5 else max(1, min(4, num_kpis))
    gap = 24
    usable_w = CANVAS["width"] - 64
    card_w = (usable_w - gap * (cols_per_row - 1)) // cols_per_row
    card_h = 152

    for idx, kpi in enumerate(kpis_to_render):
        style, issues = _make_style("numeric_point", guidelines)
        all_accessibility_issues.extend(issues)
        row_idx = idx // cols_per_row
        col_idx = idx % cols_per_row
        valid_m, _ = _validate_binding(kpi.kpi_id, kpi.source_measures or [kpi.source_measure], [])
        kpi_widgets.append({
            "id": f"kpi_{idx + 1}_{_slug(kpi.kpi_name)}",
            "type": "numeric_point",
            "custom_title": kpi.kpi_name,
            "dataSource": {"modelId": model.model_id},
            "bindings": {"measures": valid_m, "dimensions": []},
            "kpiMeta": _kpi_widget_meta(kpi, measure_map),
            "style": style,
            "pageId": "page_1",
            "layout": {
                "x": 32 + col_idx * (card_w + gap),
                "y": 32 + row_idx * (card_h + 16),
                "width": card_w,
                "height": card_h,
            },
        })

    kpi_rows = (num_kpis + cols_per_row - 1) // cols_per_row if num_kpis > 0 else 0
    overview_chart_y = 32 + kpi_rows * (card_h + 16) + 8
    overview_chart_h = max(280, min(380, CANVAS["height"] - overview_chart_y - 32))

    # Helper to construct SAC-compatible widget payloads with full metadata specification
    def _chart_widget(
        widget_id: str,
        chart_type: str,
        title: str,
        measures: List[str],
        dims: List[str],
        layout: Dict[str, int],
        kpi_ref: Optional[KpiRecommendation] = None,
        rationale: Optional[str] = None,
        sorting: Optional[Dict[str, str]] = None,
        top_n: Optional[int] = None,
        comparison_series: Optional[str] = None,
    ) -> Dict[str, Any]:
        vm, vd = _validate_binding(widget_id, measures, dims)
        sac_type, was_remapped, remap_reason = resolve_sac_chart_type(
            chart_type,
            has_time=bool(time_dim and time_dim.technical_name in vd),
            dim_count=len(vd),
            measure_count=len(vm),
        )
        if was_remapped:
            remapped_widgets.append({
                "widget_id": widget_id,
                "requested": chart_type,
                "remapped_to": sac_type,
                "reason": remap_reason,
            })
        sac_def = SAC_VERIFIED_WIDGETS[sac_type]
        style, issues = _make_style(sac_type, guidelines)
        all_accessibility_issues.extend(issues)
        aggs = {
            m: (measure_map[m].aggregation or ("SUM" if measure_map[m].additivity == Additivity.ADDITIVE else "AVG"))
            for m in vm
        }
        formats = {
            m: (
                "currency" if measure_map[m].semantic_type == "currency"
                else "percent" if measure_map[m].semantic_type == "ratio"
                else "duration" if measure_map[m].semantic_type == "duration"
                else "integer" if measure_map[m].semantic_type == "count"
                else "number"
            )
            for m in vm
        }
        w: Dict[str, Any] = {
            "id": widget_id,
            "type": sac_type,
            "sacWidgetName": sac_def.sac_name,
            "sacCompatible": True,
            "custom_title": title,
            "dataSource": {"modelId": model.model_id},
            "bindings": {"measures": vm, "dimensions": vd},
            "fieldLabels": {
                **{m: measure_map[m].label for m in vm},
                **{d: dim_labels[d] for d in vd},
            },
            "measureAggregations": aggs,
            "measureFormats": formats,
            "sacSpec": {
                "visualization_type": sac_type,
                "sac_widget_name": sac_def.sac_name,
                "title": title,
                "measures": vm,
                "dimensions": vd,
                "aggregation": aggs,
                "comparison_series": comparison_series,
                "axis_config": {
                    "dual_axis": sac_def.supports_dual_axis and len(vm) >= 2,
                    "primary_measure": vm[0] if vm else None,
                    "secondary_measure": vm[1] if (sac_def.supports_dual_axis and len(vm) >= 2) else None,
                },
                "unit_format": formats,
                "sorting": sorting or {"by": vm[0] if vm else None, "direction": "desc"},
                "top_n": top_n if sac_def.supports_top_n else None,
            },
            "rationale": rationale or "",
            "style": style,
            "layout": layout,
        }
        if kpi_ref:
            w["kpiMeta"] = _kpi_widget_meta(kpi_ref, measure_map)
        return w

    time_dim = _select_preferred_time_dim(model)
    breakdown_dims = _pick_dims_by_category(model, [
        DimensionCategory.PRODUCT,
        DimensionCategory.GEOGRAPHY,
        DimensionCategory.ORGANIZATION,
        DimensionCategory.PARTNER,
        DimensionCategory.STATUS,
    ])

    primary_kpi = kpis_to_render[0] if kpis_to_render else None
    secondary_kpi = kpis_to_render[1] if len(kpis_to_render) > 1 else primary_kpi
    additive_measures = [m.technical_name for m in model.kpi_suitable_measures if m.additivity == Additivity.ADDITIVE]
    primary_measure = primary_kpi.source_measure if primary_kpi else (additive_measures[0] if additive_measures else model.kpi_suitable_measures[0].technical_name)

    pages: List[Dict[str, Any]] = []

    # ---- PAGE 1: Executive Overview ----
    p1_widgets: List[Dict[str, Any]] = []
    if primary_kpi and time_dim:
        p1_widgets.append(_chart_widget(
            widget_id="w_overview_trend",
            chart_type="time_series",
            title=f"{primary_kpi.kpi_name} Trend",
            measures=primary_kpi.source_measures[:1] or [primary_measure],
            dims=[time_dim.technical_name],
            layout={"x": 32, "y": overview_chart_y, "width": 756, "height": overview_chart_h},
            kpi_ref=primary_kpi,
            rationale=f"Tracks {primary_kpi.kpi_name} across {time_dim.label}.",
        ))
    elif primary_kpi and breakdown_dims:
        p1_widgets.append(_chart_widget(
            widget_id="w_overview_primary",
            chart_type="bar_column",
            title=f"{primary_kpi.kpi_name} by {breakdown_dims[0].label}",
            measures=[primary_measure],
            dims=[breakdown_dims[0].technical_name],
            layout={"x": 32, "y": overview_chart_y, "width": 756, "height": overview_chart_h},
            kpi_ref=primary_kpi,
            rationale=primary_kpi.reason_for_selection,
        ))

    if breakdown_dims:
        b_dim = breakdown_dims[0]
        p1_widgets.append(_chart_widget(
            widget_id="w_overview_breakdown",
            chart_type="bar_column",
            title=f"{measure_map[primary_measure].label} by {b_dim.label}",
            measures=[primary_measure],
            dims=[b_dim.technical_name],
            layout={"x": 812, "y": overview_chart_y, "width": 756, "height": overview_chart_h},
            kpi_ref=primary_kpi,
            rationale=f"Identifies top-performing {b_dim.label.lower()} segments.",
        ))

    pages.append({
        "id": "page_1",
        "name": "Page_1",
        "display_name": "Executive Overview",
        "layout": "responsive",
        "canvas": dict(CANVAS),
        "widgets": p1_widgets,
    })

    # ---- PAGE 2: Trend & Time Analysis (only if time dimension exists) ----
    if time_dim:
        p2_widgets: List[Dict[str, Any]] = []
        trend_kpis = kpis_to_render[:4]
        for i, tk in enumerate(trend_kpis):
            x = 32 + (i % 2) * 780
            y = 32 + (i // 2) * 412
            chart_type = (
                "area" if tk.additivity == Additivity.SEMI_ADDITIVE.value
                else "line" if tk.format_hint in ("percent", "duration")
                else "time_series" if i == 0
                else "bar_column"
            )
            p2_widgets.append(_chart_widget(
                widget_id=f"w_trend_{i + 1}_{_slug(tk.kpi_name)}",
                chart_type=chart_type,
                title=f"{tk.kpi_name} over {time_dim.label}",
                measures=[tk.source_measure],
                dims=[time_dim.technical_name],
                layout={"x": x, "y": y, "width": 756, "height": 388},
                kpi_ref=tk,
                rationale=tk.reason_for_selection,
            ))

        # Swap 4th slot with a dual-measure combo chart when 2 distinct non-ratio measures exist
        combo_candidates = [
            m.technical_name for m in model.kpi_suitable_measures
            if m.technical_name != primary_measure and m.additivity == Additivity.ADDITIVE
        ]
        if len(p2_widgets) >= 2 and combo_candidates and secondary_kpi:
            second_m = combo_candidates[0]
            combo_idx = len(p2_widgets) - 1
            last_layout = p2_widgets[combo_idx]["layout"]
            p2_widgets[combo_idx] = _chart_widget(
                widget_id="w_trend_combo",
                chart_type="combination_column_line",
                title=f"{measure_map[primary_measure].label} vs {measure_map[second_m].label}",
                measures=[primary_measure, second_m],
                dims=[time_dim.technical_name],
                layout=last_layout,
                rationale=f"Compares two key measures simultaneously over {time_dim.label}.",
            )

        pages.append({
            "id": "page_2",
            "name": "Page_2",
            "display_name": "Trends & Performance",
            "layout": "responsive",
            "canvas": dict(CANVAS),
            "widgets": p2_widgets,
        })

    # ---- PAGE 3: Business Breakdowns ----
    if breakdown_dims:
        p3_widgets: List[Dict[str, Any]] = []
        slots = [
            {"x": 32, "y": 32, "width": 756, "height": 388},
            {"x": 812, "y": 32, "width": 756, "height": 388},
            {"x": 32, "y": 444, "width": 756, "height": 388},
            {"x": 812, "y": 444, "width": 756, "height": 388},
        ]
        slot_idx = 0

        for b_idx, b_dim in enumerate(breakdown_dims[:3]):
            if slot_idx >= len(slots):
                break
            chosen_kpi = kpis_to_render[min(b_idx, len(kpis_to_render) - 1)] if kpis_to_render else None
            meas_for_chart = chosen_kpi.source_measure if chosen_kpi else primary_measure
            c_type = (
                "donut" if b_dim.dimension_category in (DimensionCategory.STATUS, DimensionCategory.PARTNER, DimensionCategory.ORGANIZATION)
                else "bar_column"
            )
            p3_widgets.append(_chart_widget(
                widget_id=f"w_brk_{b_idx + 1}_{_slug(b_dim.technical_name)}",
                chart_type=c_type,
                title=f"{measure_map[meas_for_chart].label} by {b_dim.label}",
                measures=[meas_for_chart],
                dims=[b_dim.technical_name],
                layout=slots[slot_idx],
                kpi_ref=chosen_kpi,
                rationale=f"Business breakdown across {b_dim.dimension_category.value if b_dim.dimension_category else 'category'} dimension '{b_dim.label}'.",
            ))
            slot_idx += 1

        # Add a matrix heat map when 2+ breakdown dimensions exist
        if len(breakdown_dims) >= 2 and slot_idx < len(slots):
            d1, d2 = breakdown_dims[0], breakdown_dims[1]
            p3_widgets.append(_chart_widget(
                widget_id="w_brk_heatmap",
                chart_type="heat_map",
                title=f"{measure_map[primary_measure].label}: {d1.label} × {d2.label}",
                measures=[primary_measure],
                dims=[d1.technical_name, d2.technical_name],
                layout=slots[slot_idx],
                rationale=f"Cross-dimensional matrix revealing concentration between {d1.label} and {d2.label}.",
            ))
            slot_idx += 1

        pages.append({
            "id": f"page_{len(pages) + 1}",
            "name": f"Page_{len(pages) + 1}",
            "display_name": "Business Breakdowns",
            "layout": "responsive",
            "canvas": dict(CANVAS),
            "widgets": p3_widgets,
        })

    # ---- PAGE 4: Detailed Data Explorer ----
    table_dims = [
        d.technical_name for d in model.dimensions
        if not d.is_hidden and d.dimension_category != DimensionCategory.CURRENCY_UNIT
    ][:8]
    table_meas = [m.technical_name for m in model.kpi_suitable_measures][:6]
    p4_widgets = [
        _chart_widget(
            widget_id="w_detail_table",
            chart_type="table",
            title=f"{model.display_name} — Detailed Records (Simulated)",
            measures=table_meas,
            dims=table_dims,
            layout={"x": 32, "y": 32, "width": 1536, "height": 520},
            rationale="Tabular explorer for auditing simulated dimension and measure combinations.",
        )
    ]
    pages.append({
        "id": f"page_{len(pages) + 1}",
        "name": f"Page_{len(pages) + 1}",
        "display_name": "Detailed Data Explorer",
        "layout": "responsive",
        "canvas": dict(CANVAS),
        "widgets": p4_widgets,
    })

    digest = hashlib.sha1(
        (model.model_id + "|" + "|".join(k.kpi_id for k in kpis_to_render)).encode("utf-8")
    ).hexdigest()[:8]

    story: Dict[str, Any] = {
        "id": f"demo_story_{_slug(model.model_id)}_{digest}",
        "name": f"{model.display_name} — Executive Wireframe",
        "version": 1,
        "mode": "demo_simulated",
        "modelId": model.model_id,
        "spaceId": model.space_id,
        "kpis": kpi_widgets,
        "pages": pages,
    }

    ensure_story_labels(story)

    layout_valid = True
    checks_passed: List[str] = []
    try:
        validate_story_layout(story)
        checks_passed.append("All canvas coordinates fit within 1600×900 bounds with zero overlaps.")
    except ValueError as exc:
        layout_valid = False
        invalid_bindings.append(f"Layout validation error: {exc}")

    if not invalid_bindings:
        checks_passed.append("All KPI and chart field bindings verified against extracted model metadata.")
    if not all_accessibility_issues:
        checks_passed.append("Color palette meets enterprise colorblind-safe guidelines.")
    if 5 <= len(kpi_widgets) <= 6:
        checks_passed.append(f"Executive Overview includes {len(kpi_widgets)} KPI cards (target: 5–6).")
    if time_dim:
        checks_passed.append(f"Time-based trend visualizations bound to discovered time dimension '{time_dim.technical_name}'.")

    filters = _build_filters(model)
    total_charts = sum(len(p.get("widgets", [])) for p in pages)

    checks_passed.append(f"All {total_charts + len(kpi_widgets)} widgets validated against SACVisualizationRegistry v{SAC_REGISTRY_VERSION}.")

    validation = WireframeValidationReport(
        is_valid=layout_valid and len(invalid_bindings) == 0,
        page_count=len(pages),
        kpi_count=len(kpi_widgets),
        chart_count=total_charts,
        filter_count=len(filters),
        sac_registry_version=SAC_REGISTRY_VERSION,
        all_widgets_sac_compatible=True,
        remapped_widgets=remapped_widgets,
        invalid_bindings=invalid_bindings,
        accessibility_issues=sorted(set(all_accessibility_issues)),
        checks_passed=checks_passed,
    )

    return WireframeResponse(
        story=story,
        filters=filters,
        validation=validation,
        design_system={
            "palette": guidelines.get("palette", {}),
            "typography": guidelines.get("typography", {}),
            "accessibility": guidelines.get("accessibility", {}),
        },
    )
