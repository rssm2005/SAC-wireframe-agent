"""
Multi-CDS Model Intelligence Services:
- ChartRecommendationService: independent, SAC-compatible, deduplicated chart recommendations per CDS model.
- CrossModelAnalyzer: discovers shared dimensions/keys, currency/unit & grain compatibility across models.
- MultiDashboardGenerator: validates user-composed dashboards (Option A, B, or C) and generates
  independent specifications & versioned SAC-compatible Blueprints per dashboard.
"""

from __future__ import annotations
import logging
from typing import Any, Dict, List, Optional, Set, Tuple
import uuid
from pydantic import BaseModel, Field

logger = logging.getLogger("cds_multi_model")

from agents.cds_understanding import DataUnderstandingReport
from agents.classifier import Additivity, ClassifiedModel, DimensionCategory
from agents.kpi_recommender import KpiRecommendation
from agents.kpi_scoring import CustomKpiInput, KPIDefinitionValidator
from agents.sac_blueprint_generator import SACBlueprintGenerator
from agents.wireframe_builder import DashboardFilterSpec, WireframeResponse
from utils.sac_visualization_registry import (
    REGISTRY_VERSION as SAC_REGISTRY_VERSION,
    SAC_VERIFIED_WIDGETS,
    resolve_sac_chart_type,
)


class ChartRecommendationItem(BaseModel):
    chart_id: str
    source_model_id: str
    source_model_name: str
    chart_type: str
    sac_display_name: str
    measure: str
    secondary_measure: Optional[str] = None
    dimensions: List[str] = Field(default_factory=list)
    aggregation: str = "SUM"
    title: str
    subtitle: str = ""
    analytical_question: str = ""
    business_purpose: str
    business_interpretation: str = ""
    comparison_logic: str = "Category ranking"
    sorting: str = "DESC"
    axis_labels: Dict[str, str] = Field(default_factory=dict)
    number_format: str = "compact_currency"
    tooltip_fields: List[str] = Field(default_factory=list)
    legend_visible: bool = True
    legend_position: str = "top"
    suitability_score: float = 85.0
    sac_compatible: bool = True
    sac_notes: str = ""
    was_remapped: bool = False
    is_custom: bool = False


class CrossModelRelationship(BaseModel):
    relationship_id: str
    source_model: str
    target_model: str
    relationship_fields: List[str] = Field(default_factory=list)
    cardinality: str = "N:M"
    currency_compatible: bool = True
    grain_compatible: bool = True
    validation_status: str = "valid"  # valid | warning | incompatible
    rationale: str


class UserDashboardWidgetConfig(BaseModel):
    widget_id: str
    kind: str                          # "kpi" | "chart"
    source_model_id: str
    size: str = "third"                # "third" | "wide" | "full" (charts) or "kpi"
    kpi: Optional[Dict[str, Any]] = None
    chart: Optional[Dict[str, Any]] = None


class UserDashboardConfig(BaseModel):
    dashboard_id: str
    name: str
    description: str = ""
    layout_mode: str = "custom"        # "per_model" | "consolidated" | "custom"
    widgets: List[UserDashboardWidgetConfig] = Field(default_factory=list)


class ChartRecommendationService:
    """
    Recommends semantically diverse, non-duplicate, SAC-compatible analytical charts
    for a single CDS model.

    Enforces semantic duplicate prevention:
    - At most ONE donut/pie chart per measure (reserved for the best proportional mix
      dimension, such as Distribution Channel or Segment — never repeated across
      Company Code, Sales Org, and Distribution Channel).
    - Rotates across complementary measures (revenue, volume/quantity, cost/margin)
      and chart types (combo, line, bar ranking, donut share, analytical table) so
      every chart answers a distinct business question.
    """

    def recommend(
        self,
        model: ClassifiedModel,
        understanding: DataUnderstandingReport,
        max_charts: int = 6,
    ) -> List[ChartRecommendationItem]:
        prof_dims = {d.technical_name: d for d in understanding.dimension_profiles}
        meas_candidates = [
            m for m in model.measures
            if not m.is_hidden and m.kpi_suitable and m.additivity != Additivity.NON_ADDITIVE
        ]
        if not meas_candidates:
            meas_candidates = [m for m in model.measures if not m.is_hidden][:3]
        if not meas_candidates:
            return []

        primary_meas = meas_candidates[0]
        # Discover distinct secondary & volume/cost measures for analytical diversity
        qty_meas = next((m for m in meas_candidates if m.semantic_type == "quantity"), None)
        cost_meas = next((m for m in meas_candidates if "cost" in m.technical_name.lower() or "cost" in (m.label or "").lower()), None)
        secondary_meas = qty_meas or cost_meas or (meas_candidates[1] if len(meas_candidates) > 1 else None)

        recs: List[ChartRecommendationItem] = []
        seen_signatures: Set[Tuple[str, Tuple[str, ...]]] = set()
        donut_used_for_measure: Set[str] = set()

        def _add_chart(
            raw_type: str,
            measure: str,
            dims: List[str],
            title: str,
            purpose: str,
            score: float,
            question: str = "",
            comparison: str = "Category ranking",
            agg: str = "SUM",
            sec_meas: Optional[str] = None,
            legend_pos: str = "top",
            fmt: str = "compact_currency",
        ):
            sig = (measure, tuple(dims))
            if sig in seen_signatures:
                return
            # Prevent duplicate donut charts on the exact same measure
            if raw_type in ("donut", "pie"):
                if measure in donut_used_for_measure:
                    raw_type = "bar_column"
                    comparison = "Ranked comparison"
                else:
                    donut_used_for_measure.add(measure)

            seen_signatures.add(sig)
            resolved_type, was_remapped, reason = resolve_sac_chart_type(raw_type)
            sac_def = SAC_VERIFIED_WIDGETS.get(resolved_type)
            recs.append(ChartRecommendationItem(
                chart_id=f"ch_{model.model_id.lower()}_{len(recs) + 1}",
                source_model_id=model.model_id,
                source_model_name=model.display_name,
                chart_type=resolved_type,
                sac_display_name=sac_def.sac_name if sac_def else resolved_type,
                measure=measure,
                secondary_measure=sec_meas,
                dimensions=dims,
                aggregation=agg,
                title=title,
                subtitle=f"{model.display_name.split('(')[0].strip()}",
                analytical_question=question or purpose,
                business_purpose=purpose,
                business_interpretation=purpose,
                comparison_logic=comparison,
                sorting="ASC" if any("month" in d.lower() or "quarter" in d.lower() for d in dims) else "DESC",
                axis_labels={"x": dims[0] if dims else "", "y": measure},
                number_format=fmt,
                tooltip_fields=[*dims, measure] + ([sec_meas] if sec_meas else []),
                legend_visible=bool(sec_meas or resolved_type in ("donut", "pie", "combination_column_line", "stacked_bar_column")),
                legend_position="right" if resolved_type in ("donut", "pie") else legend_pos,
                suitability_score=round(score, 1),
                sac_compatible=True,
                sac_notes=reason or (sac_def.notes if sac_def else "Verified native SAC widget."),
                was_remapped=was_remapped,
            ))

        # 1. Temporal Trend (Column or Combo Column+Line if distinct secondary measure exists)
        ym_dim = next(
            (d for d in model.time_dimensions if "month" in d.technical_name.lower() or "yearmonth" in d.technical_name.lower()),
            model.time_dimensions[0] if model.time_dimensions else None,
        )
        if ym_dim:
            if secondary_meas and secondary_meas.technical_name != primary_meas.technical_name and secondary_meas.semantic_type != primary_meas.semantic_type:
                _add_chart(
                    "combination_column_line",
                    primary_meas.technical_name,
                    [ym_dim.technical_name],
                    f"{primary_meas.label} & {secondary_meas.label} Trend",
                    "Compares top-line value against volume/operational momentum over time.",
                    95.0,
                    question=f"How do {primary_meas.label} and {secondary_meas.label} evolve month over month?",
                    comparison="Period-over-period dual-axis trend",
                    sec_meas=secondary_meas.technical_name,
                )
            else:
                _add_chart(
                    "bar_column",
                    primary_meas.technical_name,
                    [ym_dim.technical_name],
                    f"Monthly {primary_meas.label} Trend",
                    "Highlights monthly progression, seasonality peaks, and period-over-period shifts.",
                    94.0,
                    question=f"How is {primary_meas.label} trending across months?",
                    comparison="Period-over-period trend with average line",
                )

        # 2. Best single proportional share dimension (EXACTLY ONE donut chart!)
        channel_or_seg = next(
            (
                d for d in model.dimensions
                if not d.is_hidden
                and d.technical_name in prof_dims
                and 2 <= prof_dims[d.technical_name].cardinality <= 4
                and any(k in d.technical_name.lower() for k in ("channel", "segment", "group", "type"))
            ),
            None,
        )
        if channel_or_seg:
            _add_chart(
                "donut",
                primary_meas.technical_name,
                [channel_or_seg.technical_name],
                f"{primary_meas.label} Mix by {channel_or_seg.label}",
                f"Reveals proportional share across {channel_or_seg.label} categories.",
                91.0,
                question=f"What share of {primary_meas.label} comes from each {channel_or_seg.label}?",
                comparison="Share of total (%)",
                legend_pos="right",
            )

        # 3. Ranked Organizational / Regional / Account Breakdown (HORIZONTAL BAR — never donut!)
        org_or_geo = next(
            (
                d for d in model.dimensions
                if not d.is_hidden
                and d.technical_name in prof_dims
                and prof_dims[d.technical_name].breakdown_suitable
                and d != channel_or_seg
                and d.dimension_category in (DimensionCategory.ORGANIZATION, DimensionCategory.GEOGRAPHY, DimensionCategory.PARTNER)
            ),
            None,
        )
        if org_or_geo:
            _add_chart(
                "bar_column",
                primary_meas.technical_name,
                [org_or_geo.technical_name],
                f"{primary_meas.label} Ranking by {org_or_geo.label}",
                f"Ranks {org_or_geo.label} performance to identify top contributors and laggards.",
                92.0,
                question=f"Which {org_or_geo.label} generates the highest {primary_meas.label}?",
                comparison="Ranked horizontal comparison",
            )

        # 4. Product / Category Secondary Measure Analysis (avoids repeating primary_meas!)
        prod_dim = next(
            (
                d for d in model.dimensions
                if not d.is_hidden
                and d.technical_name in prof_dims
                and prof_dims[d.technical_name].breakdown_suitable
                and d.dimension_category == DimensionCategory.PRODUCT
            ),
            None,
        )
        alt_meas = cost_meas or qty_meas or primary_meas
        if prod_dim and alt_meas:
            _add_chart(
                "bar_column",
                alt_meas.technical_name,
                [prod_dim.technical_name],
                f"{alt_meas.label} by {prod_dim.label}",
                f"Analyzes {alt_meas.label} distribution across product lines.",
                89.0,
                question=f"Which {prod_dim.label} drives {alt_meas.label}?",
                comparison="Product ranking",
                fmt="number" if alt_meas.semantic_type == "quantity" else "compact_currency",
            )

        # 5. Quarterly trajectory line if quarter dimension exists
        qtr_dim = next((d for d in model.time_dimensions if "quarter" in d.technical_name.lower()), None)
        if qtr_dim and len(recs) < max_charts - 1:
            _add_chart(
                "line",
                primary_meas.technical_name,
                [qtr_dim.technical_name],
                f"Quarterly {primary_meas.label} Trajectory",
                "Summarizes quarter-over-quarter momentum.",
                87.0,
                question=f"How does {primary_meas.label} compare across fiscal quarters?",
                comparison="Quarter-over-quarter line",
            )

        # 6. First-class Analytical / Reconciliation Table
        if len(recs) < max_charts:
            table_dims = [d.technical_name for d in model.dimensions if not d.is_hidden and d.dimension_category != DimensionCategory.DOCUMENT][:3]
            if table_dims:
                _add_chart(
                    "table",
                    primary_meas.technical_name,
                    table_dims,
                    f"{model.display_name.split('(')[0].strip()} — Detail Summary",
                    "Provides finance-grade granular sorting and exact multi-measure reconciliation.",
                    84.0,
                    question="What are the exact underlying values by key business dimensions?",
                    comparison="Exact reconciliation",
                    sec_meas=secondary_meas.technical_name if secondary_meas and secondary_meas.technical_name != primary_meas.technical_name else None,
                )

        # 7. Guarantee at least 4 charts per model/dashboard using remaining dimensions & measures
        fallback_dims = [
            d for d in model.dimensions
            if not d.is_hidden and d.dimension_category != DimensionCategory.TIME
        ] + [d for d in model.time_dimensions if not d.is_hidden]
        fallback_types = ["bar_column", "donut", "line", "stacked_bar_column"]
        t_idx = 0
        for d in fallback_dims:
            if len(recs) >= 4 or len(recs) >= max_charts:
                break
            for m in meas_candidates:
                if len(recs) >= 4 or len(recs) >= max_charts:
                    break
                if (m.technical_name, (d.technical_name,)) in seen_signatures:
                    continue
                ctype = fallback_types[t_idx % len(fallback_types)]
                t_idx += 1
                _add_chart(
                    ctype,
                    m.technical_name,
                    [d.technical_name],
                    f"{m.label} by {d.label}",
                    f"Breaks down {m.label} across {d.label} for comparative insight.",
                    82.0 - len(recs),
                    question=f"How does {m.label} vary by {d.label}?",
                    comparison="Dimensional breakdown",
                )

        recs.sort(key=lambda r: r.suitability_score, reverse=True)
        logger.info(
            "ChartRecommendationService model=%s recommended=%d donuts=%d types=%s",
            model.model_id,
            len(recs),
            sum(1 for r in recs if r.chart_type in ("donut", "pie")),
            [r.chart_type for r in recs],
        )
        return recs[:max_charts]

    def validate_custom_chart(
        self,
        model: ClassifiedModel,
        chart_type: str,
        measure: str,
        dimensions: List[str],
        title: str,
        secondary_measure: Optional[str] = None,
        aggregation: str = "SUM",
    ) -> Tuple[bool, List[str], ChartRecommendationItem]:
        errors: List[str] = []
        meas_map = {m.technical_name: m for m in model.measures if not m.is_hidden}
        dim_map = {d.technical_name: d for d in (model.dimensions + model.time_dimensions) if not d.is_hidden}

        if not title.strip():
            errors.append("Chart title is required.")
        if measure not in meas_map:
            errors.append(f"Measure '{measure}' is not available in CDS View '{model.model_id}'.")
        if secondary_measure and secondary_measure not in meas_map:
            errors.append(f"Secondary measure '{secondary_measure}' is not available in CDS View '{model.model_id}'.")
        for d in dimensions:
            if d not in dim_map:
                errors.append(f"Dimension '{d}' is not available in CDS View '{model.model_id}'.")

        resolved_type, was_remapped, reason = resolve_sac_chart_type(chart_type)
        sac_def = SAC_VERIFIED_WIDGETS.get(resolved_type)
        if sac_def:
            if len(dimensions) < sac_def.min_dimensions:
                errors.append(f"{sac_def.sac_name} requires at least {sac_def.min_dimensions} dimension(s).")
            if len(dimensions) > sac_def.max_dimensions:
                errors.append(f"{sac_def.sac_name} supports at most {sac_def.max_dimensions} dimension(s).")

        item = ChartRecommendationItem(
            chart_id=f"custom_ch_{uuid.uuid4().hex[:8]}",
            source_model_id=model.model_id,
            source_model_name=model.display_name,
            chart_type=resolved_type,
            sac_display_name=sac_def.sac_name if sac_def else resolved_type,
            measure=measure,
            secondary_measure=secondary_measure or None,
            dimensions=dimensions,
            aggregation=aggregation.upper(),
            title=title.strip() or f"{measure} by {', '.join(dimensions)}",
            subtitle=model.model_id,
            business_purpose="User-configured custom SAC chart.",
            legend_visible=bool(secondary_measure or resolved_type in ("donut", "pie", "combination_column_line", "stacked_bar_column")),
            suitability_score=92.0 if not errors else 40.0,
            sac_compatible=True,
            sac_notes=reason or (sac_def.notes if sac_def else ""),
            was_remapped=was_remapped,
            is_custom=True,
        )
        return len(errors) == 0, errors, item


class CrossModelAnalyzer:
    """Discovers valid shared dimensions, keys, and compatibility across multiple CDS models."""

    def analyze(self, models: List[ClassifiedModel]) -> List[CrossModelRelationship]:
        relationships: List[CrossModelRelationship] = []
        if len(models) < 2:
            return relationships

        for i in range(len(models)):
            for j in range(i + 1, len(models)):
                m1 = models[i]
                m2 = models[j]

                dims1 = {d.technical_name: d for d in (m1.dimensions + m1.time_dimensions) if not d.is_hidden}
                dims2 = {d.technical_name: d for d in (m2.dimensions + m2.time_dimensions) if not d.is_hidden}

                shared_exact = sorted(set(dims1.keys()) & set(dims2.keys()))
                # Exclude pure currency/unit technical columns from primary join keys
                join_fields = [
                    k for k in shared_exact
                    if dims1[k].dimension_category not in (DimensionCategory.CURRENCY_UNIT,)
                ]

                if not join_fields:
                    relationships.append(CrossModelRelationship(
                        relationship_id=f"rel_{m1.model_id}_{m2.model_id}",
                        source_model=m1.model_id,
                        target_model=m2.model_id,
                        relationship_fields=[],
                        cardinality="None",
                        currency_compatible=False,
                        grain_compatible=False,
                        validation_status="incompatible",
                        rationale=f"No shared business dimensions or keys discovered between {m1.model_id} and {m2.model_id}.",
                    ))
                    continue

                # Check currency & grain compatibility
                curr1 = {m.currency_field for m in m1.measures if m.currency_field}
                curr2 = {m.currency_field for m in m2.measures if m.currency_field}
                curr_compat = bool(curr1 and curr2) or (not curr1 and not curr2)

                has_time_join = any(dims1[k].role.value == "time" for k in join_fields)
                has_entity_join = any(
                    dims1[k].dimension_category in (
                        DimensionCategory.PARTNER, DimensionCategory.PRODUCT, DimensionCategory.ORGANIZATION, DimensionCategory.GEOGRAPHY
                    )
                    for k in join_fields
                )

                if has_entity_join and has_time_join:
                    status = "valid"
                    card = "N:M (Conformed Dimensions)"
                    grain_ok = True
                    rationale = f"Conformed dimensions ({', '.join(join_fields[:4])}) allow safe cross-model filtering and aligned KPIs."
                elif has_entity_join or has_time_join:
                    status = "warning"
                    card = "N:M (Partial Conformance)"
                    grain_ok = True
                    rationale = f"Partial conformance on {', '.join(join_fields[:3])}; avoid mixing incompatible document-item grains."
                else:
                    status = "incompatible"
                    card = "None"
                    grain_ok = False
                    rationale = "Shared fields are insufficient for safe analytical joining."

                relationships.append(CrossModelRelationship(
                    relationship_id=f"rel_{m1.model_id}_{m2.model_id}",
                    source_model=m1.model_id,
                    target_model=m2.model_id,
                    relationship_fields=join_fields,
                    cardinality=card,
                    currency_compatible=curr_compat,
                    grain_compatible=grain_ok,
                    validation_status=status,
                    rationale=rationale,
                ))

        return relationships


class MultiDashboardGenerator:
    """Validates and builds independent dashboards + SAC Blueprints from user configuration."""

    def __init__(self):
        self.kpi_validator = KPIDefinitionValidator()
        self.bp_generator = SACBlueprintGenerator()

    def generate_dashboards(
        self,
        dashboards: List[UserDashboardConfig],
        models_by_id: Dict[str, ClassifiedModel],
        accepted_relationships: List[CrossModelRelationship],
    ) -> List[Dict[str, Any]]:
        results: List[Dict[str, Any]] = []
        valid_rel_pairs = {
            tuple(sorted([r.source_model, r.target_model]))
            for r in accepted_relationships
            if r.validation_status in ("valid", "warning")
        }

        for dash in dashboards:
            if not dash.widgets:
                raise ValueError(f"Dashboard '{dash.name}' has no widgets selected.")

            source_ids = sorted({w.source_model_id for w in dash.widgets})
            for sid in source_ids:
                if sid not in models_by_id:
                    raise ValueError(f"Dashboard '{dash.name}' references unknown CDS model '{sid}'.")

            # If multiple models are combined on one dashboard, ensure relationships are valid & accepted
            if len(source_ids) > 1:
                for i in range(len(source_ids)):
                    for j in range(i + 1, len(source_ids)):
                        pair = tuple(sorted([source_ids[i], source_ids[j]]))
                        if pair not in valid_rel_pairs:
                            raise ValueError(
                                f"Dashboard '{dash.name}' combines '{source_ids[i]}' and '{source_ids[j]}' without an accepted valid cross-model relationship."
                            )

            # Validate every KPI & chart widget against its own source CDS model
            kpi_widgets = [w for w in dash.widgets if w.kind == "kpi" and w.kpi]
            chart_widgets = [w for w in dash.widgets if w.kind == "chart" and w.chart]

            validated_kpis: List[KpiRecommendation] = []
            for kw in kpi_widgets:
                m = models_by_id[kw.source_model_id]
                k_dict = kw.kpi
                chk = self.kpi_validator.validate(
                    CustomKpiInput(
                        kpi_id=k_dict.get("kpi_id"),
                        kpi_name=k_dict.get("kpi_name", ""),
                        description=k_dict.get("business_explanation", ""),
                        primary_measure=k_dict.get("source_measure", ""),
                        secondary_measure=(k_dict.get("source_measures") or [None, None])[1] if len(k_dict.get("source_measures") or []) > 1 else None,
                        aggregation=k_dict.get("aggregation", "SUM"),
                        formula=k_dict.get("formula"),
                        dimensions=k_dict.get("suitable_dimensions") or [],
                        unit=k_dict.get("unit"),
                        currency_field=k_dict.get("currency_field"),
                    ),
                    m,
                )
                if not chk.is_valid:
                    raise ValueError(f"KPI '{k_dict.get('kpi_name')}' on '{dash.name}' failed validation: {'; '.join(chk.errors)}")
                validated_kpis.append(KpiRecommendation(**k_dict))

            # Build per-dashboard wireframe & accurate SAC blueprint reflecting ONLY the user's selected widgets
            primary_model = models_by_id[source_ids[0]]
            bp_widgets: List[Dict[str, Any]] = []
            canvas_w = 1440
            margin_x = 16

            # Position KPIs in top horizontal row
            if validated_kpis:
                gap_x = 8
                n_k = len(validated_kpis)
                kpi_w = int((canvas_w - margin_x * 2 - gap_x * (n_k - 1)) / n_k)
                for idx, kw in enumerate(kpi_widgets):
                    k = validated_kpis[idx]
                    bp_widgets.append({
                        "widgetId": k.kpi_id,
                        "widgetName": k.kpi_name,
                        "widgetType": "KPI",
                        "dashboardPage": dash.name,
                        "displayTitle": k.kpi_name,
                        "description": k.business_explanation,
                        "sourceModel": kw.source_model_id,
                        "position": {"x": margin_x + idx * (kpi_w + gap_x), "y": 148, "width": kpi_w, "height": 90, "zIndex": 2},
                        "dataBinding": {
                            "sourceModel": models_by_id[kw.source_model_id].display_name,
                            "cdsTechnicalName": kw.source_model_id,
                            "primaryMeasure": k.source_measure,
                            "secondaryMeasure": k.source_measures[1] if len(k.source_measures) > 1 else None,
                            "selectedDimensions": k.suitable_dimensions,
                            "aggregationMethod": k.aggregation,
                            "formula": k.formula,
                            "currency": k.currency_field or k.unit,
                            "unit": k.unit or k.unit_field,
                            "decimalPrecision": 2,
                        },
                        "chartConfig": {
                            "sacChartType": "Numeric Point",
                            "sacWidgetId": "numeric_point",
                            "chartTitle": k.kpi_name,
                            "chartSubtitle": kw.source_model_id,
                            "colors": ["#1769C2", "#13865C", "#D04452", "#718096"],
                        },
                        "style": SACBlueprintGenerator._kpi_style(),
                        "sacCompatibility": {
                            "status": "native",
                            "sacWidgetId": "numeric_point",
                            "sacDisplayName": "Numeric Point",
                            "notes": "Native SAC Numeric Point widget.",
                            "limitations": ["Angular mini-sparkline requires SAC custom widget or adjacent mini-chart."],
                            "manualSteps": [f"Bind Numeric Point to {kw.source_model_id}.{k.source_measure} ({k.aggregation})."],
                        },
                    })

            # Position charts cleanly in a 3-column (3x2 for 6 charts) non-overlapping grid below KPI row
            cur_y = 264 if validated_kpis else 148
            cur_x = margin_x
            row_max_h = 260
            chart_gap = 12
            third_w = int((canvas_w - margin_x * 2 - chart_gap * 2) / 3)
            for cw in chart_widgets:
                ch = cw.chart
                raw_type = ch.get("chart_type", "bar_column")
                resolved_type, was_remapped, remap_reason = resolve_sac_chart_type(raw_type)
                sac_def = SAC_VERIFIED_WIDGETS.get(resolved_type)

                w_span = (
                    canvas_w - margin_x * 2
                    if cw.size == "full"
                    else (third_w * 2 + chart_gap if cw.size == "wide" else third_w)
                )
                if cur_x + w_span > canvas_w - margin_x + 4:
                    cur_x = margin_x
                    cur_y += row_max_h + chart_gap

                bp_widgets.append({
                    "widgetId": cw.widget_id,
                    "widgetName": ch.get("title", "Chart"),
                    "widgetType": "Table" if resolved_type == "table" else "Chart",
                    "dashboardPage": dash.name,
                    "displayTitle": ch.get("title", "Chart"),
                    "description": ch.get("business_purpose", ""),
                    "sourceModel": cw.source_model_id,
                    "position": {"x": cur_x, "y": cur_y, "width": w_span, "height": row_max_h, "zIndex": 2},
                    "dataBinding": {
                        "sourceModel": models_by_id[cw.source_model_id].display_name,
                        "cdsTechnicalName": cw.source_model_id,
                        "primaryMeasure": ch.get("measure"),
                        "secondaryMeasure": ch.get("secondary_measure"),
                        "selectedDimensions": ch.get("dimensions") or [],
                        "aggregationMethod": ch.get("aggregation", "SUM"),
                        "formula": None,
                    },
                    "chartConfig": {
                        "sacChartType": sac_def.sac_name if sac_def else resolved_type,
                        "sacWidgetId": resolved_type,
                        "categoryAxis": (ch.get("dimensions") or [None])[0],
                        "valueAxis": ch.get("measure"),
                        "series": [m for m in [ch.get("measure"), ch.get("secondary_measure")] if m],
                        "measures": [m for m in [ch.get("measure"), ch.get("secondary_measure")] if m],
                        "dimensions": ch.get("dimensions") or [],
                        "legendVisible": ch.get("legend_visible", True),
                        "legendPosition": ch.get("legend_position", "top"),
                        "colors": ["#1769C2", "#8DBCE8", "#163A5F", "#45A1D9"],
                        "chartTitle": ch.get("title"),
                        "chartSubtitle": cw.source_model_id,
                    },
                    "style": SACBlueprintGenerator._chart_style(),
                    "sacCompatibility": {
                        "status": "limited" if was_remapped else "native",
                        "sacWidgetId": resolved_type,
                        "sacDisplayName": sac_def.sac_name if sac_def else resolved_type,
                        "notes": sac_def.notes if sac_def else "Verified native SAC widget.",
                        "limitations": [remap_reason] if was_remapped and remap_reason else [],
                        "manualSteps": [f"Add {sac_def.sac_name if sac_def else resolved_type} bound to {cw.source_model_id}."],
                    },
                })
                cur_x += w_span + chart_gap

            blueprint = {
                "blueprintVersion": SACBlueprintGenerator.BLUEPRINT_VERSION,
                "sacRegistryVersion": SAC_REGISTRY_VERSION,
                "dashboard": {
                    "dashboardId": dash.dashboard_id,
                    "dashboardName": dash.name,
                    "description": dash.description or f"User-composed SAC dashboard from {', '.join(source_ids)}.",
                    "sourceCdsView": primary_model.display_name if len(source_ids) == 1 else f"Consolidated ({len(source_ids)} CDS Views)",
                    "sourceTechnicalName": ", ".join(source_ids),
                    "sourceModels": source_ids,
                    "relationships": [
                        r.model_dump() for r in accepted_relationships
                        if r.source_model in source_ids and r.target_model in source_ids
                    ],
                    "canvasWidth": canvas_w,
                    "canvasHeight": max(900, cur_y + row_max_h + 40),
                    "backgroundColor": "#F4F8FD",
                    "filterPanelBackgroundColor": "#EAF3FA",
                    "headerBackgroundColor": "#102A43",
                    "theme": "Royal Blue Enterprise (PowerPoint SAC Reference)",
                    "pageNavigation": [{"pageId": dash.dashboard_id, "title": dash.name}],
                    "globalFilters": [],
                    "widgetCount": len(bp_widgets),
                    "blueprintVersion": SACBlueprintGenerator.BLUEPRINT_VERSION,
                },
                "widgets": bp_widgets,
                "sacCompatibilitySummary": {
                    "nativeCount": sum(1 for w in bp_widgets if w["sacCompatibility"]["status"] == "native"),
                    "limitedCount": sum(1 for w in bp_widgets if w["sacCompatibility"]["status"] == "limited"),
                    "manualCount": 0,
                    "unsupportedCount": 0,
                    "importDisclaimer": "Internal SAC Builder Blueprint JSON representing this dashboard's exact configured widgets.",
                },
            }

            results.append({
                "dashboard_id": dash.dashboard_id,
                "name": dash.name,
                "layout_mode": dash.layout_mode,
                "source_models": source_ids,
                "kpi_widgets": [w.model_dump() for w in kpi_widgets],
                "chart_widgets": [w.model_dump() for w in chart_widgets],
                "blueprint": blueprint,
            })

        return results
