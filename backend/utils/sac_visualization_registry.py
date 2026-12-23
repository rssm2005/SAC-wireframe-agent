"""
Centralized SAC Visualization Registry.

Single source of truth enforcing strict SAP Analytics Cloud (SAC) native widget
compatibility between AI recommendations, generated dashboard specifications,
and frontend ECharts previews.

Reference: SAP Analytics Cloud Story Builder Chart Types (help.sap.com).
Only universally supported core native SAC story widgets are allowed in output
specifications. Unverified or restricted types (e.g., Sankey, Treemap, Sunburst,
Radar, Custom SVG/HTML) are rejected or automatically remapped to the closest
verified SAC-compatible alternative.
"""

from __future__ import annotations
from dataclasses import dataclass, asdict
from typing import Any, Dict, List, Optional, Tuple


REGISTRY_VERSION = "1.0.0"


@dataclass(frozen=True)
class SACWidgetDefinition:
    id: str
    sac_name: str
    sac_category: str          # comparison | trend | correlation | distribution | indicator | table
    min_measures: int
    max_measures: int
    min_dimensions: int
    max_dimensions: int
    supports_comparison_series: bool
    supports_top_n: bool
    supports_dual_axis: bool
    verified_native_sac: bool = True
    notes: str = ""


# Verified core native SAP Analytics Cloud Story Builder widgets
SAC_VERIFIED_WIDGETS: Dict[str, SACWidgetDefinition] = {
    "bar_column": SACWidgetDefinition(
        id="bar_column",
        sac_name="Bar / Column",
        sac_category="comparison",
        min_measures=1,
        max_measures=5,
        min_dimensions=1,
        max_dimensions=2,
        supports_comparison_series=True,
        supports_top_n=True,
        supports_dual_axis=False,
        notes="Native SAC Vertical Column / Horizontal Bar chart (clustered comparison supported).",
    ),
    "stacked_bar_column": SACWidgetDefinition(
        id="stacked_bar_column",
        sac_name="Stacked Bar / Column",
        sac_category="comparison",
        min_measures=1,
        max_measures=5,
        min_dimensions=1,
        max_dimensions=2,
        supports_comparison_series=True,
        supports_top_n=True,
        supports_dual_axis=False,
        notes="Native SAC Stacked and 100% Stacked Bar/Column chart.",
    ),
    "line": SACWidgetDefinition(
        id="line",
        sac_name="Line",
        sac_category="trend",
        min_measures=1,
        max_measures=5,
        min_dimensions=1,
        max_dimensions=2,
        supports_comparison_series=True,
        supports_top_n=False,
        supports_dual_axis=False,
        notes="Native SAC Line chart for sequential/time-based trends.",
    ),
    "time_series": SACWidgetDefinition(
        id="time_series",
        sac_name="Time Series",
        sac_category="trend",
        min_measures=1,
        max_measures=5,
        min_dimensions=1,
        max_dimensions=2,
        supports_comparison_series=True,
        supports_top_n=False,
        supports_dual_axis=False,
        notes="Native SAC Time Series chart requiring a time dimension.",
    ),
    "area": SACWidgetDefinition(
        id="area",
        sac_name="Area",
        sac_category="trend",
        min_measures=1,
        max_measures=4,
        min_dimensions=1,
        max_dimensions=2,
        supports_comparison_series=True,
        supports_top_n=False,
        supports_dual_axis=False,
        notes="Native SAC Area chart for magnitude over time.",
    ),
    "stacked_area": SACWidgetDefinition(
        id="stacked_area",
        sac_name="Stacked Area",
        sac_category="trend",
        min_measures=1,
        max_measures=5,
        min_dimensions=1,
        max_dimensions=2,
        supports_comparison_series=True,
        supports_top_n=False,
        supports_dual_axis=False,
        notes="Native SAC Stacked Area chart.",
    ),
    "combination_column_line": SACWidgetDefinition(
        id="combination_column_line",
        sac_name="Combination Column & Line",
        sac_category="comparison",
        min_measures=2,
        max_measures=5,
        min_dimensions=1,
        max_dimensions=2,
        supports_comparison_series=True,
        supports_top_n=True,
        supports_dual_axis=True,
        notes="Native SAC dual-axis combo chart; also used to render Pareto (Column + Cumulative % Line).",
    ),
    "combination_stacked_column_line": SACWidgetDefinition(
        id="combination_stacked_column_line",
        sac_name="Combination Stacked Column & Line",
        sac_category="comparison",
        min_measures=2,
        max_measures=5,
        min_dimensions=1,
        max_dimensions=2,
        supports_comparison_series=True,
        supports_top_n=True,
        supports_dual_axis=True,
        notes="Native SAC Stacked Column + Line combination chart.",
    ),
    "pie": SACWidgetDefinition(
        id="pie",
        sac_name="Pie",
        sac_category="distribution",
        min_measures=1,
        max_measures=1,
        min_dimensions=1,
        max_dimensions=1,
        supports_comparison_series=False,
        supports_top_n=True,
        supports_dual_axis=False,
        notes="Native SAC Pie chart (recommended for ≤6 low-cardinality slices).",
    ),
    "donut": SACWidgetDefinition(
        id="donut",
        sac_name="Donut (Pie Ring)",
        sac_category="distribution",
        min_measures=1,
        max_measures=1,
        min_dimensions=1,
        max_dimensions=1,
        supports_comparison_series=False,
        supports_top_n=True,
        supports_dual_axis=False,
        notes="Native SAC Donut configuration of the Pie widget (low-cardinality composition).",
    ),
    "scatterplot": SACWidgetDefinition(
        id="scatterplot",
        sac_name="Scatterplot",
        sac_category="correlation",
        min_measures=2,
        max_measures=3,
        min_dimensions=1,
        max_dimensions=2,
        supports_comparison_series=False,
        supports_top_n=False,
        supports_dual_axis=False,
        notes="Native SAC Scatterplot for correlating two measures.",
    ),
    "bubble": SACWidgetDefinition(
        id="bubble",
        sac_name="Bubble",
        sac_category="correlation",
        min_measures=2,
        max_measures=3,
        min_dimensions=1,
        max_dimensions=2,
        supports_comparison_series=False,
        supports_top_n=False,
        supports_dual_axis=False,
        notes="Native SAC Bubble chart for 2–3 correlated measures.",
    ),
    "waterfall": SACWidgetDefinition(
        id="waterfall",
        sac_name="Waterfall",
        sac_category="comparison",
        min_measures=1,
        max_measures=10,
        min_dimensions=0,
        max_dimensions=1,
        supports_comparison_series=False,
        supports_top_n=False,
        supports_dual_axis=False,
        notes="Native SAC Waterfall chart for positive/negative bridge breakdowns.",
    ),
    "numeric_point": SACWidgetDefinition(
        id="numeric_point",
        sac_name="Numeric Point",
        sac_category="indicator",
        min_measures=1,
        max_measures=2,
        min_dimensions=0,
        max_dimensions=0,
        supports_comparison_series=True,
        supports_top_n=False,
        supports_dual_axis=False,
        notes="Native SAC Numeric Point KPI tile (supports variance/comparison reference).",
    ),
    "bullet": SACWidgetDefinition(
        id="bullet",
        sac_name="Bullet",
        sac_category="comparison",
        min_measures=1,
        max_measures=2,
        min_dimensions=0,
        max_dimensions=1,
        supports_comparison_series=True,
        supports_top_n=True,
        supports_dual_axis=False,
        notes="Native SAC Bullet chart for actual vs target/threshold comparison.",
    ),
    "heat_map": SACWidgetDefinition(
        id="heat_map",
        sac_name="Heat Map",
        sac_category="distribution",
        min_measures=1,
        max_measures=1,
        min_dimensions=2,
        max_dimensions=2,
        supports_comparison_series=False,
        supports_top_n=False,
        supports_dual_axis=False,
        notes="Native SAC Heat Map matrix (alternatively renderable as Table with conditional formatting).",
    ),
    "table": SACWidgetDefinition(
        id="table",
        sac_name="Table",
        sac_category="table",
        min_measures=1,
        max_measures=20,
        min_dimensions=1,
        max_dimensions=20,
        supports_comparison_series=True,
        supports_top_n=True,
        supports_dual_axis=False,
        notes="Native SAC Table / Crosstab supporting sorting, totals, and conditional formatting.",
    ),
}

# Disallowed, unverified, or alias chart types mapped strictly to closest native SAC alternative
DISALLOWED_OR_ALIAS_REMAPS: Dict[str, Tuple[str, str]] = {
    # Simple naming aliases -> canonical SAC ID
    "column": ("bar_column", "Alias normalized to native SAC Bar / Column."),
    "bar": ("bar_column", "Alias normalized to native SAC Bar / Column."),
    "column_chart": ("bar_column", "Alias normalized to native SAC Bar / Column."),
    "bar_chart": ("bar_column", "Alias normalized to native SAC Bar / Column."),
    "line_chart": ("line", "Alias normalized to native SAC Line."),
    "area_chart": ("area", "Alias normalized to native SAC Area."),
    "pie_chart": ("pie", "Alias normalized to native SAC Pie."),
    "donut_chart": ("donut", "Alias normalized to native SAC Donut (Pie Ring)."),
    "doughnut": ("donut", "Alias normalized to native SAC Donut (Pie Ring)."),
    "heatmap": ("heat_map", "Alias normalized to native SAC Heat Map."),
    "scatter": ("scatterplot", "Alias normalized to native SAC Scatterplot."),
    "combo": ("combination_column_line", "Alias normalized to native SAC Combination Column & Line."),
    "kpi": ("numeric_point", "Alias normalized to native SAC Numeric Point."),
    "kpi_card": ("numeric_point", "Alias normalized to native SAC Numeric Point."),
    "timeseries": ("time_series", "Alias normalized to native SAC Time Series."),
    "crosstab": ("table", "Alias normalized to native SAC Table / Crosstab."),
    "pareto": ("combination_column_line", "Pareto mapped to native SAC Combination Column & Line (dual axis)."),
    # Restricted / unverified / excluded visualizations -> closest native SAC alternative
    "sankey": ("table", "Sankey diagrams excluded by strict SAC registry; remapped to Table / Crosstab."),
    "tree_map": ("bar_column", "Treemap excluded by strict SAC registry; remapped to ranked Bar / Column."),
    "treemap": ("bar_column", "Treemap excluded by strict SAC registry; remapped to ranked Bar / Column."),
    "sunburst": ("donut", "Sunburst chart unsupported natively in SAC; remapped to Donut."),
    "radar": ("bar_column", "Radar chart excluded by strict SAC registry; remapped to Bar / Column."),
    "funnel": ("bar_column", "Funnel chart excluded by strict SAC registry; remapped to ranked Bar / Column."),
    "box_plot": ("table", "Box plot excluded by strict SAC registry; remapped to statistical summary Table."),
    "marimekko": ("stacked_bar_column", "Marimekko excluded by strict SAC registry; remapped to Stacked Bar / Column."),
    "histogram": ("bar_column", "Histogram excluded by strict SAC registry; remapped to Bar / Column."),
    "cluster_bubble": ("bubble", "Cluster Bubble remapped to native SAC Bubble chart."),
    "gauge": ("numeric_point", "Gauge remapped to native SAC Numeric Point indicator."),
    "sparkline": ("line", "Custom sparkline excluded by strict SAC registry; remapped to native SAC Line chart."),
    "custom_svg": ("table", "Custom SVG visualization disallowed; remapped to native SAC Table."),
    "custom_html": ("table", "Custom HTML visualization disallowed; remapped to native SAC Table."),
}


def get_allowed_chart_ids() -> List[str]:
    return sorted(SAC_VERIFIED_WIDGETS.keys())


def is_sac_compatible(chart_type: str) -> bool:
    return str(chart_type or "").strip().lower().replace(" ", "_").replace("-", "_") in SAC_VERIFIED_WIDGETS


def resolve_sac_chart_type(
    requested_type: Optional[str],
    *,
    has_time: bool = False,
    dim_count: int = 1,
    measure_count: int = 1,
    semantic_type: Optional[str] = None,
) -> Tuple[str, bool, Optional[str]]:
    """
    Validate a requested visualization type against the strict SACVisualizationRegistry.

    Returns:
        (canonical_sac_chart_id, was_remapped, remap_reason)
    """
    cleaned = str(requested_type or "").strip().lower().replace(" ", "_").replace("-", "_")
    remapped = False
    reason: Optional[str] = None

    if cleaned in SAC_VERIFIED_WIDGETS:
        resolved = cleaned
    elif cleaned in DISALLOWED_OR_ALIAS_REMAPS:
        resolved, reason = DISALLOWED_OR_ALIAS_REMAPS[cleaned]
        remapped = True
    else:
        resolved = "line" if (has_time and semantic_type in ("ratio", "duration")) else ("time_series" if has_time else "bar_column")
        remapped = True
        reason = f"Unsupported/unknown chart type '{requested_type}' remapped to native SAC '{resolved}'."

    # Guard against structural binding mismatches
    defn = SAC_VERIFIED_WIDGETS[resolved]
    if resolved == "time_series" and not has_time:
        resolved = "bar_column"
        remapped = True
        reason = "Time Series requires a time dimension; remapped to Bar / Column."
    elif resolved == "heat_map" and dim_count < 2:
        resolved = "bar_column"
        remapped = True
        reason = "Heat Map requires 2 dimensions; remapped to Bar / Column."
    elif resolved in ("combination_column_line", "combination_stacked_column_line", "scatterplot", "bubble") and measure_count < 2:
        resolved = "time_series" if has_time else "bar_column"
        remapped = True
        reason = f"{defn.sac_name} requires ≥2 measures; remapped to native SAC '{resolved}'."
    elif resolved in ("numeric_point",) and dim_count > 0:
        # For chart breakdown recommendations, never collapse to a single numeric_point
        resolved = "time_series" if has_time else "bar_column"
        remapped = True
        reason = f"Multi-dimensional KPI breakdown remapped from Numeric Point to '{resolved}'."

    return resolved, remapped, reason


def get_registry_catalog() -> Dict[str, Any]:
    return {
        "registry_version": REGISTRY_VERSION,
        "policy": "strict_native_sac_only",
        "allowed_widgets": {k: asdict(v) for k, v in SAC_VERIFIED_WIDGETS.items()},
        "disallowed_remaps": {
            k: {"remapped_to": target, "reason": rsn}
            for k, (target, rsn) in DISALLOWED_OR_ALIAS_REMAPS.items()
        },
    }
