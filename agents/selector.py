"""
Chart selection engine.
"""

from __future__ import annotations
import json
import re
from typing import List, Optional
from rich.console import Console

from utils.models import DataShape, ChartRecommendation
from clients.llm_client import generate_recommendation

console = Console()


def select_charts(shapes: List[DataShape]) -> List[ChartRecommendation]:
    """
    Uses the Centralized LLM Engine to determine the optimal dashboard layout (multiple charts) from multiple models,
    combining SAC best practices and live Datasphere metadata.
    """
    system_prompt = """
    You are a Master SAP Analytics Cloud (SAC) Data Architect and an Expert React ECharts Developer. You are provided with 'DataShape' profiles of MULTIPLE datasets (their measures, dimensions, and properties) and live data previews.
    Your ultimate goal is to design a world-class, deeply insightful data storytelling dashboard.
    You must evaluate all 27 available chart types, but you must be EXTREMELY SELECTIVE. ONLY recommend a chart if it provides exceptional, unique analytical value for these specific datasets. Discard weak, redundant, or generic chart options.
    CRITICAL REQUIREMENT: Include 3 or 4 'numeric_point' (KPI) cards when distinct relevant measures exist in metadata, representing the top headline metrics discovered in the model.

    To achieve this, you MUST follow this analytical framework:
    PHASE 1 (Metadata Deep Dive): Map semantic roles across the provided models. Are there time-series fields? Are there geographic hierarchies? What are the core transactional measures vs calculated ratios?
    PHASE 2 (Live Data Interrogation): Look explicitly at 'FULL METADATA INVENTORY' and 'LIVE DATA PREVIEWS' for each model. Understand cardinality, detect mostly null columns, and identify the exact data shapes.
    PHASE 3 (De-duplication, Business Naming & Perfect Binding Selection): Ensure every recommended widget has a distinct analytical purpose, unique `(chart_type, source_model, binding)` combination, and a crisp executive `"custom_title"` (3-6 business words such as `"Total Purchase Order Volume"` or `"Net Sales by Plant & Product"`, never raw camelCase/snake_case IDs). DO NOT mix fields from different source models in the same chart; every field in a chart MUST belong to the SAME `source_model`.

    Your rationales MUST read like a Senior Data Scientist explaining their visualization choices to a CEO, explicitly citing findings from the live data.

    You must output a pure JSON array of widget recommendations. No markdown, no markdown backticks, just the raw JSON array.

    Format for each object in the array:
    {
      "chart_type": "<chart_id>",
      "custom_title": "<Concise Business KPI or Chart Title (3-6 words)>",
      "confidence": 0.95,
      "source_model": "<model_id_from_metadata>",
      "rationale": "Why this chart fits these fields",
      "binding": {
         "measures": ["<measure_technical_name>"],
         "dimensions": ["<dimension_technical_name>"]
      }
    }

    Available Chart Types (chart_id):
    bar_column, line, numeric_point, gauge, combination_column_line, pareto, stacked_bar_column,
    combination_stacked_column_line, area, stacked_area, pie, donut, bullet, time_series, heat_map,
    waterfall, tree_map, box_plot, marimekko, bubble, histogram, scatterplot, cluster_bubble,
    radar, funnel, sankey, table

    STRICT CHART BINDING LIMITS:
    You MUST adhere strictly to these min/max field limits for each chart type. If you violate these, the frontend will crash!
    - table: 1 to 20 Measures, 1 to 20 Dimensions (Virtually unlimited, use for heavy data grids).
    - pie / donut: EXACTLY 1 Measure, EXACTLY 1 Dimension.
    - numeric_point / gauge: EXACTLY 1 Measure, 0 Dimensions.
    - combination / pareto: REQUIRES 2 to 5 Measures, 1 to 2 Dimensions.
    - scatterplot / bubble / cluster_bubble: REQUIRES 2 to 3 Measures, 1 to 2 Dimensions.
    - heat_map / marimekko / sankey: EXACTLY 1 Measure, EXACTLY 2 Dimensions.
    - tree_map: EXACTLY 1 Measure, 1 to 3 Dimensions.
    - radar: 1 to 5 Measures, EXACTLY 1 Dimension.
    - waterfall: 1 to 10 Measures, 0 to 1 Dimensions.
    - ALL OTHER CHARTS (bar_column, line, area, etc.): 1 to 5 Measures, 1 to 2 Dimensions (for visual clarity).

    Guidelines:
    - time_series / line: MUST be used if there is a 'has_time' property or time dimension.
    - numeric_point / gauge: Best for single headline KPIs (1 measure, no dimensions).
    - pie / donut: Use for composition when cardinality is very low (< 7).
    - tree_map / marimekko: Use for composition with hierarchical data or high cardinality.
    - combination_column_line / pareto: Use when correlating two distinct measures against a shared dimension, ESPECIALLY if mixing 'currency' and 'quantity' or 'ratio'.
    - scatterplot / bubble: Use when correlating 2 or 3 measures against a high cardinality dimension.
    - waterfall: Use for financial flow or incremental measure changes.
    - sankey: Use for flow data (needs 'Source' and 'Target' style dimensions).
    - box_plot / histogram: Use for statistical distribution analysis of a measure.
    - heat_map: Use for matrix analysis (requires 2 dimensions and 1 measure), or if `has_geo` is true (as a pseudo-map).
    - funnel: MUST be used if dimension sample_values indicate a pipeline or sequence (e.g., Lead, Proposal, Closed).
    - If `has_geo` is true, strongly prefer heat_map or tree_map over standard charts.
    - Always include at least one 'table' showing detailed data.
    - Pick fields that actually exist in the provided shape. NEVER append numbers, digits, or suffixes to field names; always use the exact technical names from the metadata inventory.
    - CRITICAL INSTRUCTION: If a chart type supports multiple dimensions or measures (like combination charts, scatterplot, heat_map, bubble, stacked charts), you MUST bind multiple relevant fields to it. Do NOT restrict yourself to just 1 measure and 1 dimension if the chart thrives on multiple bindings. Act like a highly experienced SAC developer maximizing the data visualization!
    """

    detailed_metadata = []
    live_data_previews = {}
    summary_stats = {}

    for shape in shapes:
        model_id = shape.model_id
        for m in shape.measures:
            detailed_metadata.append({"model_id": model_id, "name": m.technical_name, "role": "Measure", "type": m.data_type, "semantic_type": m.semantic_type})
        for d in shape.dimensions:
            detailed_metadata.append({"model_id": model_id, "name": d.technical_name, "role": "Dimension", "type": d.data_type, "is_geo": d.is_geo, "sample_values": d.sample_values})
        live_data_previews[model_id] = shape.live_data_preview
        summary_stats[model_id] = {
            "Has Time": shape.has_time,
            "Has Geo": shape.has_geo,
            "Measure Types Profile": shape.measure_types,
            "Max Cardinality": shape.max_cardinality,
            "Hierarchy Depth": shape.hierarchy_depth
        }

    user_prompt = f"""
    FULL METADATA INVENTORY ACROSS ALL MODELS (JSON):
    {json.dumps(detailed_metadata, indent=2)}

    LIVE DATA PREVIEWS (Top Sample Rows by Model):
    {json.dumps(live_data_previews, indent=2)}

    DataShape Summaries by Model:
    {json.dumps(summary_stats, indent=2)}
    """

    console.print("[cyan]Requesting dashboard blueprint from Centralized LLM...[/cyan]")
    response_text = generate_recommendation(system_prompt, user_prompt)

    recommendations: List[ChartRecommendation] = []

    valid_fields_by_model = {}
    for shape in shapes:
        valid_fields_by_model[shape.model_id] = {
            "measures": {m.technical_name: m.technical_name for m in shape.measures},
            "dimensions": {d.technical_name: d.technical_name for d in shape.dimensions},
            "measures_lower": {m.technical_name.lower(): m.technical_name for m in shape.measures},
            "dimensions_lower": {d.technical_name.lower(): d.technical_name for d in shape.dimensions},
            "measures_stripped": {re.sub(r'[\d_]+$', '', m.technical_name.lower()): m.technical_name for m in shape.measures},
            "dimensions_stripped": {re.sub(r'[\d_]+$', '', d.technical_name.lower()): d.technical_name for d in shape.dimensions},
        }

    def heal_field(raw_name: str, model_id: str, is_measure: bool) -> str:
        if not raw_name or not model_id or model_id not in valid_fields_by_model:
            return raw_name
        model_fields = valid_fields_by_model[model_id]
        key = "measures" if is_measure else "dimensions"
        key_lower = "measures_lower" if is_measure else "dimensions_lower"
        key_strip = "measures_stripped" if is_measure else "dimensions_stripped"

        if raw_name in model_fields[key]:
            return model_fields[key][raw_name]
        name_lower = str(raw_name).strip().lower()
        if name_lower in model_fields[key_lower]:
            return model_fields[key_lower][name_lower]
        name_stripped = re.sub(r'[\d_]+$', '', name_lower)
        if name_stripped in model_fields[key_strip]:
            corrected = model_fields[key_strip][name_stripped]
            console.print(f"[dim]Aligned field name against model schema: '{raw_name}' -> '{corrected}'[/dim]")
            return corrected
        return raw_name

    if response_text:
        try:
            cleaned_text = response_text.strip()
            match = re.search(r'\[\s*\{.*\}\s*\]', cleaned_text, re.DOTALL)
            if match:
                data = json.loads(match.group(0))
            else:
                if cleaned_text.startswith("```json"):
                    cleaned_text = cleaned_text[7:]
                if cleaned_text.startswith("```"):
                    cleaned_text = cleaned_text[3:]
                if cleaned_text.endswith("```"):
                    cleaned_text = cleaned_text[:-3]
                data = json.loads(cleaned_text.strip())

            if isinstance(data, dict):
                for key in ("widget_recommendations", "recommendations", "charts", "widgets", "data"):
                    if isinstance(data.get(key), list):
                        data = data[key]
                        break
                else:
                    for v in data.values():
                        if isinstance(v, list):
                            data = v
                            break

            if isinstance(data, list):
                for item in data:
                    if not isinstance(item, dict):
                        continue
                    c_type = item.get("chart_type") or item.get("chartType") or item.get("chart") or item.get("type") or "numeric_point"
                    c_type = str(c_type).lower().replace(" ", "_").replace("-", "_")
                    conf = item.get("confidence") or item.get("score") or 0.9
                    try:
                        conf = float(conf)
                    except (ValueError, TypeError):
                        conf = 0.9
                    rat = item.get("rationale") or item.get("purpose") or item.get("description") or item.get("reason") or "Analytical chart recommendation."
                    src_model = item.get("source_model") or item.get("sourceModel") or (shapes[0].model_id if shapes else None)
                    bind = item.get("binding") or item.get("bindings") or {}
                    if not isinstance(bind, dict):
                        bind = {}

                    raw_measures = bind.get("measures") or []
                    if isinstance(raw_measures, list):
                        bind["measures"] = [heal_field(m, src_model, is_measure=True) for m in raw_measures]
                    raw_dims = bind.get("dimensions") or []
                    if isinstance(raw_dims, list):
                        bind["dimensions"] = [heal_field(d, src_model, is_measure=False) for d in raw_dims]

                    raw_custom_title = str(item.get("custom_title") or item.get("title") or "").strip() or None

                    dedup_key = (
                        c_type,
                        str(src_model or ""),
                        tuple(str(x) for x in (bind.get("measures") or [])),
                        tuple(str(x) for x in (bind.get("dimensions") or [])),
                    )
                    if any(
                        (
                            r.chart_type,
                            str(r.source_model or ""),
                            tuple(str(x) for x in (r.binding.get("measures") or [])),
                            tuple(str(x) for x in (r.binding.get("dimensions") or [])),
                        ) == dedup_key
                        for r in recommendations
                    ):
                        continue

                    norm_item = {
                        "chart_type": c_type,
                        "confidence": conf,
                        "rationale": str(rat),
                        "source_model": src_model,
                        "binding": bind,
                        "is_recommended": item.get("is_recommended", True),
                        "is_applicable": item.get("is_applicable", True),
                        "custom_title": raw_custom_title,
                    }
                    try:
                        recommendations.append(ChartRecommendation(**norm_item))
                    except Exception as item_err:
                        console.print(f"[yellow]Skipping invalid chart recommendation: {item_err}[/yellow]")

        except Exception as e:
            console.print(f"[bold red]Failed to parse LLM JSON: {e}[/bold red]")
            console.print(f"Raw response: {response_text}")

    # Intelligent deterministic synthesis from live DataShape metadata if LLM was unavailable
    if not recommendations and shapes:
        console.print("[bold yellow][Prescriptive Agent] LLM unavailable; synthesizing analytical chart recommendations directly from DataShape metadata...[/bold yellow]")
        primary_shape = shapes[0]
        model_id = primary_shape.model_id
        meas_names = [m.technical_name for m in primary_shape.measures]
        dim_names = [d.technical_name for d in primary_shape.dimensions]

        for m_name in meas_names[:3]:
            recommendations.append(ChartRecommendation(
                chart_type="numeric_point",
                confidence=0.95,
                rationale=f"Primary executive headline KPI for '{m_name}' providing instant operational awareness.",
                source_model=model_id,
                binding={"measures": [m_name], "dimensions": []},
                is_recommended=True,
                is_applicable=True,
            ))

        if dim_names and meas_names:
            primary_dim = dim_names[0]
            compare_meas = meas_names[:2]
            recommendations.append(ChartRecommendation(
                chart_type="combination_column_line" if len(compare_meas) >= 2 else "bar_column",
                confidence=0.90,
                rationale=f"Strategic volumetric analysis of {', '.join(compare_meas)} segmented by '{primary_dim}'.",
                source_model=model_id,
                binding={"measures": compare_meas, "dimensions": [primary_dim]},
                is_recommended=True,
                is_applicable=True,
            ))

        if len(dim_names) >= 2 and meas_names:
            sec_dim = dim_names[1]
            recommendations.append(ChartRecommendation(
                chart_type="stacked_bar_column",
                confidence=0.85,
                rationale=f"Distribution analysis across '{sec_dim}' to identify concentration and variance patterns.",
                source_model=model_id,
                binding={"measures": meas_names[:2], "dimensions": [sec_dim]},
                is_recommended=True,
                is_applicable=True,
            ))

        status_dims = [d for d in dim_names if any(k in d.lower() for k in ("status", "type", "category", "code"))]
        target_donut_dim = status_dims[0] if status_dims else (dim_names[0] if dim_names else None)
        if target_donut_dim and meas_names:
            recommendations.append(ChartRecommendation(
                chart_type="donut",
                confidence=0.80,
                rationale=f"Proportional composition breakdown by '{target_donut_dim}' highlighting category distribution.",
                source_model=model_id,
                binding={"measures": [meas_names[0]], "dimensions": [target_donut_dim]},
                is_recommended=True,
                is_applicable=True,
            ))

        if dim_names and meas_names:
            recommendations.append(ChartRecommendation(
                chart_type="table",
                confidence=0.75,
                rationale="Detailed tabular explorer of key dimensions and measures.",
                source_model=model_id,
                binding={"measures": meas_names[:5], "dimensions": dim_names[:5]},
                is_recommended=True,
                is_applicable=True,
            ))

    return evaluate_all_charts(shapes[0] if shapes else None, recommendations)


def evaluate_all_charts(shape: Optional[DataShape], llm_recs: List[ChartRecommendation]) -> List[ChartRecommendation]:
    ALL_CHART_TYPES = [
        'bar_column', 'line', 'numeric_point', 'gauge', 'combination_column_line',
        'pareto', 'stacked_bar_column', 'combination_stacked_column_line', 'area',
        'stacked_area', 'pie', 'donut', 'bullet', 'time_series', 'heat_map',
        'waterfall', 'tree_map', 'box_plot', 'marimekko', 'bubble', 'histogram',
        'scatterplot', 'cluster_bubble', 'radar', 'funnel', 'sankey', 'table'
    ]

    num_meas = len(shape.measures) if shape else 0
    num_dims = len(shape.dimensions) if shape else 0
    fallback_model_id = shape.model_id if shape else ""

    comprehensive_list: List[ChartRecommendation] = []
    seen_chart_types = set()

    # Preserve every LLM-recommended widget (including multiple numeric_point KPIs)
    for rec in llm_recs:
        seen_chart_types.add(rec.chart_type)
        comprehensive_list.append(ChartRecommendation(
            chart_type=rec.chart_type,
            confidence=rec.confidence,
            source_model=rec.source_model or fallback_model_id,
            rationale=rec.rationale,
            binding=rec.binding,
            is_recommended=True,
            is_applicable=True,
            custom_title=getattr(rec, "custom_title", None),
        ))

    time_dims = [d for d in shape.dimensions if d.role.value == 'time'] if shape else []

    for ctype in ALL_CHART_TYPES:
        if ctype in seen_chart_types:
            continue

        is_applicable = True
        reason = "Applicable, but not the top LLM recommendation for this dataset."

        chart_meas = []
        chart_dims = []

        if shape and num_meas > 0:
            if ctype in ('combination_column_line', 'pareto', 'combination_stacked_column_line', 'bubble', 'scatterplot', 'bullet'):
                chart_meas = [m.technical_name for m in shape.measures[:2]]
            else:
                chart_meas = [shape.measures[0].technical_name]

        if shape and num_dims > 0:
            if ctype in ('heat_map', 'sankey', 'marimekko'):
                chart_dims = [d.technical_name for d in shape.dimensions[:2]]
            elif ctype == 'table':
                chart_dims = [d.technical_name for d in shape.dimensions[:5]]
                chart_meas = [m.technical_name for m in shape.measures[:5]]
            elif ctype in ('time_series', 'line') and time_dims:
                chart_dims = [time_dims[0].technical_name]
            else:
                chart_dims = [shape.dimensions[0].technical_name]

        if ctype == 'time_series' and not (shape and shape.has_time):
            is_applicable = False
            reason = "Requires a time dimension (has_time=true)."
        elif ctype in ('combination_column_line', 'pareto', 'combination_stacked_column_line', 'bubble', 'scatterplot', 'bullet') and num_meas < 2:
            is_applicable = False
            reason = "Requires at least 2 measures."
        elif ctype in ('heat_map', 'sankey', 'marimekko') and num_dims < 2:
            is_applicable = False
            reason = "Requires at least 2 dimensions."
        elif ctype in ('numeric_point', 'gauge') and num_meas < 1:
            is_applicable = False
            reason = "Requires at least 1 measure."
        elif ctype in ('pie', 'donut') and num_dims < 1:
            is_applicable = False
            reason = "Requires at least 1 dimension."

        comprehensive_list.append(ChartRecommendation(
            chart_type=ctype,
            confidence=0.1,
            source_model=fallback_model_id,
            rationale=reason,
            binding={"measures": chart_meas, "dimensions": chart_dims},
            is_recommended=False,
            is_applicable=is_applicable,
        ))

    comprehensive_list.sort(key=lambda x: (not x.is_recommended, not x.is_applicable))
    return comprehensive_list
