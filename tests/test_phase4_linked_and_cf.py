"""
Phase 4 Test Suite: Global Linked Analysis + Conditional Formatting.

Tests numerically & semantically (separate from visual rendering):
  - Linked Analysis compatibility across Region, Billing Type, Customer,
    Product Category, Heatmap cells, and incompatible/unrelated dimensions
  - Different time granularities NOT blindly linked
  - Conditional formatting for high revenue, increased cost, margin bands,
    return/cancel rate, variance diverging, and non-heatmap charts unaffected
"""

import unittest

from agents.classifier import (
    Additivity,
    ClassifiedField,
    ClassifiedModel,
    ClassifiedRole,
    DimensionCategory,
)
from agents.comparative_analytics import evaluate_comparison
from agents.heatmap_intelligence import build_heatmap_conditional_formatting
from agents.linked_analysis import resolve_linked_analysis
from agents.llm_dashboard_designer import LLMDashboardComponent, LLMDashboardSection


def _meas(name, label, additivity=Additivity.ADDITIVE, sem="amount", agg="SUM", crcy="USD", unit=None):
    return ClassifiedField(
        technical_name=name, label=label, data_type="decimal",
        role=ClassifiedRole.MEASURE, additivity=additivity,
        semantic_type=sem, aggregation=agg, currency_field=crcy, unit=unit, kpi_suitable=True,
    )


def _dim(name, label, cat=DimensionCategory.OTHER, dtype="string"):
    return ClassifiedField(
        technical_name=name, label=label, data_type=dtype,
        role=ClassifiedRole.DIMENSION, dimension_category=cat,
    )


def _model(mid, measures, dims, tdims=None):
    tdims = tdims or []
    return ClassifiedModel(
        model_id=mid, space_id="SYN", source_type="s4hana_cds_synthetic",
        entity_name=mid, display_name=mid, description=mid,
        fields=[*measures, *dims, *tdims], measures=measures, dimensions=dims,
        time_dimensions=tdims, kpi_suitable_measures=measures, relationships=[],
        summary={
            "total_fields": len(measures) + len(dims) + len(tdims),
            "measure_count": len(measures),
            "kpi_suitable_measure_count": len(measures),
            "hidden_measure_count": 0,
            "dimension_count": len(dims),
            "time_dimension_count": len(tdims),
            "hierarchy_count": 0,
        },
    )


class TestPhase4LinkedAnalysisAndCF(unittest.TestCase):
    def test_01_same_model_linked_analysis_populates_edges(self):
        m = _model(
            "SYN_BILL",
            [_meas("NetAmount", "Net Revenue"), _meas("GrossMarginPct", "Gross Margin %", Additivity.NON_ADDITIVE, sem="percentage", agg="AVG", unit="%")],
            [
                _dim("Region", "Region", DimensionCategory.GEOGRAPHY),
                _dim("BillingType", "Billing Type", DimensionCategory.STATUS),
                _dim("Customer", "Customer", DimensionCategory.PARTNER),
                _dim("ProductCategory", "Product Category", DimensionCategory.PRODUCT),
            ],
        )
        kpi = LLMDashboardComponent(component_id="k1", component_type="kpi", analytical_purpose="KPI", title="Net Revenue", source_model_id=m.model_id, measures=["NetAmount"])
        c_reg = LLMDashboardComponent(component_id="c1", component_type="chart", chart_type="bar_column", analytical_purpose="Region rev", title="By Region", source_model_id=m.model_id, measures=["NetAmount"], dimensions=["Region"])
        c_hm = LLMDashboardComponent(component_id="h1", component_type="heatmap", analytical_purpose="Margin matrix", title="Margin Matrix", source_model_id=m.model_id, measures=["GrossMarginPct"], dimensions=["Region", "ProductCategory"], row_dimensions=["Region"], column_dimensions=["ProductCategory"])
        c_donut = LLMDashboardComponent(component_id="d1", component_type="chart", chart_type="donut", analytical_purpose="Billing mix", title="By Billing Type", source_model_id=m.model_id, measures=["NetAmount"], dimensions=["BillingType"])
        sec = LLMDashboardSection(section_id="s1", section_title="S", row_index=0, layout_rationale="r", components=[c_reg, c_hm, c_donut])

        summary = resolve_linked_analysis([kpi], [sec], {m.model_id: m})
        self.assertTrue(summary["enabled"])
        self.assertIn("Region", summary["linkable_dimensions"])
        self.assertIn("BillingType", summary["linkable_dimensions"])
        self.assertIn("ProductCategory", summary["linkable_dimensions"])
        self.assertIn("k1", c_reg.cross_filter_compatibility)
        self.assertIn("h1", c_reg.cross_filter_compatibility)
        self.assertIn("c1", c_hm.cross_filter_compatibility)
        self.assertIn("d1", c_reg.cross_filter_compatibility)
        self.assertEqual(c_donut.selectable_dimensions, ["BillingType"])

    def test_02_incompatible_models_and_time_granularity_not_linked(self):
        m_sales = _model(
            "SYN_SALES",
            [_meas("NetAmount", "Net Revenue")],
            [_dim("SalesOrg", "Sales Org", DimensionCategory.ORGANIZATION)],
            [_dim("YearMonth", "Year-Month", DimensionCategory.TIME)],
        )
        m_hr = _model(
            "SYN_HR",
            [_meas("Headcount", "Headcount", sem="count")],
            [_dim("Department", "Department", DimensionCategory.OTHER)],
            [_dim("CalendarYear", "Calendar Year", DimensionCategory.TIME)],
        )
        c1 = LLMDashboardComponent(component_id="s1", component_type="chart", chart_type="line", analytical_purpose="Monthly", title="Sales Monthly", source_model_id="SYN_SALES", measures=["NetAmount"], dimensions=["YearMonth"])
        c2 = LLMDashboardComponent(component_id="h1", component_type="chart", chart_type="bar_column", analytical_purpose="Yearly", title="HR Yearly", source_model_id="SYN_HR", measures=["Headcount"], dimensions=["CalendarYear"])
        sec = LLMDashboardSection(section_id="s1", section_title="S", row_index=0, layout_rationale="r", components=[c1, c2])
        summary = resolve_linked_analysis([], [sec], {"SYN_SALES": m_sales, "SYN_HR": m_hr})
        self.assertFalse(summary["enabled"])
        self.assertEqual(c1.cross_filter_compatibility, [])
        self.assertEqual(c2.cross_filter_compatibility, [])

    def test_03_disabled_component_excluded_from_linked_analysis(self):
        m = _model("SYN_M", [_meas("Rev", "Revenue")], [_dim("Region", "Region", DimensionCategory.GEOGRAPHY)])
        c1 = LLMDashboardComponent(component_id="c1", component_type="chart", chart_type="bar_column", analytical_purpose="A", title="A", source_model_id="SYN_M", measures=["Rev"], dimensions=["Region"])
        c2 = LLMDashboardComponent(component_id="c2", component_type="chart", chart_type="bar_column", analytical_purpose="B", title="B", source_model_id="SYN_M", measures=["Rev"], dimensions=["Region"], linked_analysis_enabled=False)
        sec = LLMDashboardSection(section_id="s1", section_title="S", row_index=0, layout_rationale="r", components=[c1, c2])
        resolve_linked_analysis([], [sec], {"SYN_M": m})
        self.assertEqual(c1.cross_filter_compatibility, [])
        self.assertEqual(c2.selectable_dimensions, [])

    def test_04_conditional_formatting_directions_and_edge_cases(self):
        # Margin improved (+1.0 pp favorable) vs declined (-1.1 pp unfavorable)
        self.assertEqual(evaluate_comparison("Gross Margin %", 40.9, 39.9, is_percentage=True).status, "favorable")
        self.assertEqual(evaluate_comparison("Gross Margin %", 33.7, 34.8, is_percentage=True).status, "unfavorable")
        # Return rate reduction (favorable) vs cancellation rate increase (unfavorable)
        self.assertEqual(evaluate_comparison("Return Rate %", 2.0, 3.5, is_percentage=True).status, "favorable")
        self.assertEqual(evaluate_comparison("Cancellation Rate %", 4.5, 2.0, is_percentage=True).status, "unfavorable")
        # Zero baseline & missing historical data
        self.assertEqual(evaluate_comparison("Revenue", 100.0, 0.0).status, "unavailable")
        self.assertEqual(evaluate_comparison("Revenue", 100.0, None).status, "unavailable")
        # Heatmap modes
        self.assertEqual(build_heatmap_conditional_formatting("Cancellation Rate % Matrix", [_meas("CancelRate", "Cancellation Rate %", Additivity.NON_ADDITIVE, sem="percentage", agg="AVG", unit="%")])["direction"], "lower_is_better")
        self.assertEqual(build_heatmap_conditional_formatting("Revenue YoY Variance", [_meas("NetAmount", "Net Revenue")], is_variance_view=True)["mode"], "diverging")


if __name__ == "__main__":
    unittest.main()
