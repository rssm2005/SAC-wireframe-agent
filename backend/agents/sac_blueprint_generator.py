"""
Comprehensive Versioned SAC-Compatible Dashboard Blueprint Generator.

Produces the full JSON blueprint containing:
A. Dashboard configuration (ID, name, CDS View, canvas 1440x900, grid, theme, pages, filters)
B. Widget configuration (ID, name, type, page, title, description, zIndex)
C. Data binding configuration (source model, CDS name, primary/secondary measures, dims, agg, formula, currency/unit, formatting)
D. Chart configuration (native SAC chart type, axes, series, labels, legend, tooltip, colors)
E. Complete explicit HEX styling configuration (no vague colour names)
F. Exact top-left coordinate positioning (x, y, width, height, zIndex) with zero overlap
G. SAC compatibility matrix (native | limited | manual | unsupported)
"""

from __future__ import annotations
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field

from agents.classifier import ClassifiedModel
from agents.kpi_recommender import KpiRecommendation
from agents.wireframe_builder import DashboardFilterSpec, WireframeResponse
from utils.sac_visualization_registry import (
    REGISTRY_VERSION as SAC_REGISTRY_VERSION,
    SAC_VERIFIED_WIDGETS,
    resolve_sac_chart_type,
)


SAC_PAGES_META = [
    {"pageId": "executive", "title": "Executive"},
    {"pageId": "trend", "title": "Trend"},
    {"pageId": "sales_area", "title": "Sales Area"},
    {"pageId": "sales_team", "title": "Sales Team"},
    {"pageId": "customers", "title": "Customers"},
    {"pageId": "retention", "title": "Retention"},
    {"pageId": "products", "title": "Products"},
    {"pageId": "margin", "title": "Margin"},
    {"pageId": "returns_target", "title": "Returns & Target"},
    {"pageId": "billing_detail", "title": "Billing Detail"},
]


class SACBlueprintGenerator:
    """Builds a complete, versioned, SAC-compatible Dashboard Blueprint JSON."""

    BLUEPRINT_VERSION = "2.0.0"
    CANVAS_WIDTH = 1440
    CANVAS_HEIGHT = 900

    @staticmethod
    def _kpi_style() -> Dict[str, Any]:
        return {
            "backgroundColor": "#FFFFFF",
            "borderColor": "#D8E5F1",
            "borderWidth": 1,
            "borderRadius": 3,
            "boxShadow": "0 1px 2px rgba(18, 52, 90, 0.04)",
            "leftBorderColor": "#1769C2",
            "leftBorderWidth": 5,
            "titleFontFamily": "Inter, IBM Plex Sans, sans-serif",
            "titleFontSize": 12,
            "titleFontWeight": 500,
            "titleColor": "#20364D",
            "valueFontFamily": "Inter, IBM Plex Sans, sans-serif",
            "valueFontSize": 23,
            "valueFontWeight": 700,
            "valueColor": "#1769C2",
            "unitFontSize": 10,
            "unitColor": "#657C93",
            "legendFontSize": 11,
            "legendColor": "#657C93",
            "axisFontSize": 11,
            "axisColor": "#657C93",
            "positiveColor": "#13865C",
            "negativeColor": "#D04452",
            "neutralColor": "#718096",
            "hoverStyle": {
                "borderColor": "#1769C2",
                "leftBorderColor": "#2491E8",
                "boxShadow": "0 4px 14px rgba(0, 112, 192, 0.13)",
            },
        }

    @staticmethod
    def _chart_style() -> Dict[str, Any]:
        return {
            "backgroundColor": "#FFFFFF",
            "borderColor": "#D8E5F1",
            "borderWidth": 1,
            "borderRadius": 4,
            "boxShadow": "0 1px 3px rgba(18, 52, 90, 0.04)",
            "leftBorderColor": "#D8E5F1",
            "leftBorderWidth": 1,
            "titleFontFamily": "Inter, IBM Plex Sans, sans-serif",
            "titleFontSize": 14,
            "titleFontWeight": 600,
            "titleColor": "#1769C2",
            "valueFontFamily": "Inter, IBM Plex Sans, sans-serif",
            "valueFontSize": 12,
            "valueFontWeight": 600,
            "valueColor": "#20364D",
            "unitFontSize": 11,
            "unitColor": "#657C93",
            "legendFontSize": 11,
            "legendColor": "#657C93",
            "axisFontSize": 11,
            "axisColor": "#657C93",
            "positiveColor": "#13865C",
            "negativeColor": "#D04452",
            "neutralColor": "#718096",
            "seriesPalette": ["#1769C2", "#8DBCE8", "#163A5F", "#45A1D9", "#A8D5F2", "#5B83B4"],
            "hoverStyle": {
                "borderColor": "#1769C2",
                "boxShadow": "0 4px 12px rgba(23, 105, 194, 0.12)",
            },
        }

    def generate(
        self,
        model: ClassifiedModel,
        kpis: List[KpiRecommendation],
        wireframe: WireframeResponse,
        filters: List[DashboardFilterSpec],
        kpi_metadata_extras: Optional[Dict[str, Dict[str, Any]]] = None,
    ) -> Dict[str, Any]:
        extras = kpi_metadata_extras or {}
        widgets_bp: List[Dict[str, Any]] = []

        # 1. KPI Widgets across top horizontal strip (exact non-overlapping coordinates)
        kpi_list = kpis[:7]
        kpi_count = max(1, len(kpi_list))
        margin_x = 16
        gap_x = 8
        avail_w = self.CANVAS_WIDTH - (margin_x * 2) - (gap_x * (kpi_count - 1))
        kpi_w = int(avail_w / kpi_count)
        kpi_y = 148
        kpi_h = 90

        for idx, kpi in enumerate(kpi_list):
            ex = extras.get(kpi.kpi_id, {})
            x = margin_x + idx * (kpi_w + gap_x)
            sec_meas = ex.get("secondary_measure") or (kpi.source_measures[1] if len(kpi.source_measures) > 1 else None)
            widgets_bp.append({
                "widgetId": kpi.kpi_id,
                "widgetName": kpi.kpi_name,
                "widgetType": "KPI",
                "dashboardPage": "Executive",
                "displayTitle": kpi.kpi_name,
                "description": kpi.business_explanation,
                "position": {
                    "x": x,
                    "y": kpi_y,
                    "width": kpi_w,
                    "height": kpi_h,
                    "zIndex": 2,
                },
                "dataBinding": {
                    "sourceModel": model.display_name,
                    "cdsTechnicalName": model.model_id,
                    "primaryMeasure": kpi.source_measure,
                    "secondaryMeasure": sec_meas,
                    "additionalMeasures": kpi.source_measures[2:] if len(kpi.source_measures) > 2 else [],
                    "selectedDimensions": kpi.suitable_dimensions,
                    "aggregationMethod": kpi.aggregation,
                    "formula": kpi.formula,
                    "filters": [f.field for f in filters[:4]],
                    "sorting": {"field": kpi.source_measure, "direction": "DESC"},
                    "ranking": None,
                    "currency": kpi.currency_field or kpi.unit,
                    "unit": kpi.unit or kpi.unit_field,
                    "decimalPrecision": ex.get("decimal_precision", 1 if kpi.format_hint == "percent" else 2),
                    "numberFormatting": kpi.format_hint,
                    "timeDimension": next((d.technical_name for d in model.time_dimensions), None),
                    "comparisonPeriod": ex.get("comparison_logic", "Latest Period vs Period Avg"),
                },
                "chartConfig": {
                    "sacChartType": "Numeric Point",
                    "sacWidgetId": "numeric_point",
                    "categoryAxis": None,
                    "valueAxis": kpi.source_measure,
                    "series": [kpi.source_measure],
                    "measures": kpi.source_measures or [kpi.source_measure],
                    "dimensions": [],
                    "aggregation": kpi.aggregation,
                    "sorting": "NONE",
                    "dataLabels": True,
                    "legendVisible": False,
                    "legendPosition": "none",
                    "tooltipConfig": {"showVariance": True, "showComparison": True},
                    "axisTitles": {"x": None, "y": None},
                    "axisFormatting": kpi.format_hint,
                    "gridlinesVisible": False,
                    "colors": ["#1769C2", "#13865C", "#D04452", "#718096"],
                    "chartTitle": kpi.kpi_name,
                    "chartSubtitle": kpi.unit or kpi.currency_field or "",
                },
                "style": self._kpi_style(),
                "sacCompatibility": {
                    "status": "native",
                    "sacWidgetId": "numeric_point",
                    "sacDisplayName": SAC_VERIFIED_WIDGETS["numeric_point"].sac_name,
                    "notes": "Supported natively in SAC as Numeric Point chart with variance & reference line.",
                    "limitations": ["Inline angular sparkline requires SAC custom widget or adjacent mini-line chart if recreated verbatim in SAC."],
                    "manualSteps": [
                        f"Insert Numeric Point chart bound to CDS View {model.model_id}.",
                        f"Bind Primary Value to {kpi.source_measure} ({kpi.aggregation}).",
                        "Set Left Border Width = 5px (#1769C2) in Styling Panel.",
                    ],
                },
            })

        # 2. Chart & Table Widgets from Wireframe Pages
        story_pages = (wireframe.story or {}).get("pages", [])
        for p_idx, page in enumerate(story_pages):
            page_title = page.get("title") or f"Page {p_idx + 1}"
            page_widgets = page.get("widgets") or []
            chart_widgets = [w for w in page_widgets if w.get("type") != "numeric_point"]

            for w_idx, w in enumerate(chart_widgets):
                raw_type = w.get("type", "bar_column")
                resolved_type, was_remapped, remap_reason = resolve_sac_chart_type(raw_type)
                sac_meta = SAC_VERIFIED_WIDGETS.get(resolved_type)

                # Assign clean 2-column / 3-column grid coordinates below KPI strip
                row_idx = w_idx // 2
                col_idx = w_idx % 2
                w_width = 696
                w_height = 240
                wx = 16 + col_idx * (w_width + 16)
                wy = 250 + row_idx * (w_height + 12)

                dims = w.get("bindings", {}).get("dimensions", [])
                meas = w.get("bindings", {}).get("measures", [])
                w_title = w.get("title") or f"{', '.join(meas) or 'Metric'} by {', '.join(dims) or 'Category'}"

                widgets_bp.append({
                    "widgetId": w.get("id") or f"w_{p_idx}_{w_idx}",
                    "widgetName": w_title,
                    "widgetType": "Table" if resolved_type == "table" else "Chart",
                    "dashboardPage": page_title,
                    "displayTitle": w_title,
                    "description": f"SAC {sac_meta.sac_name if sac_meta else resolved_type} widget on {page_title}.",
                    "position": {
                        "x": wx,
                        "y": wy,
                        "width": w_width,
                        "height": w_height,
                        "zIndex": 2,
                    },
                    "dataBinding": {
                        "sourceModel": model.display_name,
                        "cdsTechnicalName": model.model_id,
                        "primaryMeasure": meas[0] if meas else None,
                        "secondaryMeasure": meas[1] if len(meas) > 1 else None,
                        "additionalMeasures": meas[2:] if len(meas) > 2 else [],
                        "selectedDimensions": dims,
                        "aggregationMethod": "SUM",
                        "formula": None,
                        "filters": [f.field for f in filters[:4]],
                        "sorting": {"field": meas[0] if meas else (dims[0] if dims else None), "direction": "DESC"},
                        "ranking": {"topN": 10} if len(dims) == 1 and resolved_type == "bar_column" else None,
                        "currency": next((m.currency_field for m in model.measures if m.technical_name in meas and m.currency_field), None),
                        "unit": next((m.unit or m.unit_field for m in model.measures if m.technical_name in meas and (m.unit or m.unit_field)), None),
                        "decimalPrecision": 2,
                        "numberFormatting": "compact",
                        "timeDimension": next((d for d in dims if any(td.technical_name == d for td in model.time_dimensions)), None),
                        "comparisonPeriod": None,
                    },
                    "chartConfig": {
                        "sacChartType": sac_meta.sac_name if sac_meta else resolved_type,
                        "sacWidgetId": resolved_type,
                        "categoryAxis": dims[0] if dims else None,
                        "valueAxis": meas[0] if meas else None,
                        "series": meas,
                        "measures": meas,
                        "dimensions": dims,
                        "aggregation": "SUM",
                        "sorting": "DESC",
                        "dataLabels": resolved_type in ("donut", "pie", "waterfall"),
                        "legendVisible": len(meas) > 1 or resolved_type in ("donut", "pie", "stacked_bar_column"),
                        "legendPosition": "right" if resolved_type in ("donut", "pie") else "top",
                        "tooltipConfig": {"trigger": "axis" if resolved_type != "donut" else "item", "backgroundColor": "#FFFFFF", "borderColor": "#1769C2"},
                        "axisTitles": {"x": dims[0] if dims else "", "y": meas[0] if meas else ""},
                        "axisFormatting": "compact",
                        "gridlinesVisible": resolved_type not in ("donut", "pie", "table"),
                        "colors": ["#1769C2", "#8DBCE8", "#163A5F", "#45A1D9"],
                        "chartTitle": w_title,
                        "chartSubtitle": f"{model.model_id}",
                    },
                    "style": self._chart_style(),
                    "sacCompatibility": {
                        "status": "limited" if was_remapped else "native",
                        "sacWidgetId": resolved_type,
                        "sacDisplayName": sac_meta.sac_name if sac_meta else resolved_type,
                        "notes": sac_meta.notes if sac_meta else "Verified native SAC widget.",
                        "limitations": [remap_reason] if was_remapped and remap_reason else [],
                        "manualSteps": [
                            f"Add {sac_meta.sac_name if sac_meta else resolved_type} widget bound to {model.model_id}.",
                            f"Set Dimension(s): {', '.join(dims) or 'None'} | Measure(s): {', '.join(meas) or 'None'}.",
                        ],
                    },
                })

        return {
            "blueprintVersion": self.BLUEPRINT_VERSION,
            "sacRegistryVersion": SAC_REGISTRY_VERSION,
            "dashboard": {
                "dashboardId": f"sac_bp_{model.model_id.lower()}",
                "dashboardName": f"{model.display_name} — Enterprise SAC Dashboard",
                "description": f"SAC-compatible dashboard blueprint generated from SAP CDS Consumption View {model.model_id}.",
                "sourceCdsView": model.display_name,
                "sourceTechnicalName": model.model_id,
                "canvasWidth": self.CANVAS_WIDTH,
                "canvasHeight": self.CANVAS_HEIGHT,
                "gridLayout": {"columns": 12, "gutterPx": 8, "kpiRowHeightPx": 90},
                "backgroundColor": "#F4F8FD",
                "filterPanelBackgroundColor": "#EAF3FA",
                "headerBackgroundColor": "#102A43",
                "theme": "Royal Blue Enterprise (PowerPoint SAC Reference)",
                "pageNavigation": SAC_PAGES_META,
                "globalFilters": [f.model_dump() for f in filters],
                "widgetCount": len(widgets_bp),
                "blueprintVersion": self.BLUEPRINT_VERSION,
            },
            "widgets": widgets_bp,
            "sacCompatibilitySummary": {
                "nativeCount": sum(1 for w in widgets_bp if w["sacCompatibility"]["status"] == "native"),
                "limitedCount": sum(1 for w in widgets_bp if w["sacCompatibility"]["status"] == "limited"),
                "manualCount": sum(1 for w in widgets_bp if w["sacCompatibility"]["status"] == "manual"),
                "unsupportedCount": sum(1 for w in widgets_bp if w["sacCompatibility"]["status"] == "unsupported"),
                "importDisclaimer": "This JSON is an internal SAC Builder Blueprint specification. Individual SAC tenants require story creation via SAC UI or authorized Story REST API.",
            },
        }
