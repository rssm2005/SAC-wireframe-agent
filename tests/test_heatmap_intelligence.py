"""
Global Heatmap Threshold Intelligence Test Suite.

Verifies that EVERY Gemini-selected heatmap across ANY synthetic CDS domain
or measure type automatically receives a validated `conditional_formatting`
configuration, NEVER reuses margin thresholds for non-margin metrics, NEVER
fabricates business targets, and leaves non-heatmap charts untouched.
"""

import unittest

from agents.classifier import (
    Additivity,
    ClassifiedField,
    ClassifiedModel,
    ClassifiedRole,
    DimensionCategory,
)
from agents.heatmap_intelligence import build_heatmap_conditional_formatting
from agents.llm_dashboard_designer import (
    LLMDashboardComponent,
    LLMDashboardDesigner,
    LLMDashboardSection,
)


def _meas(name, label, additivity=Additivity.ADDITIVE, sem="amount", agg="SUM", unit=None, crcy=None, ufield=None):
    return ClassifiedField(
        technical_name=name, label=label, data_type="decimal",
        role=ClassifiedRole.MEASURE, additivity=additivity,
        semantic_type=sem, aggregation=agg, unit=unit,
        currency_field=crcy, unit_field=ufield, kpi_suitable=True,
    )


def _dim(name, label, cat=DimensionCategory.OTHER):
    return ClassifiedField(
        technical_name=name, label=label, data_type="string",
        role=ClassifiedRole.DIMENSION, dimension_category=cat,
    )


def _model(mid, measures, dims):
    return ClassifiedModel(
        model_id=mid, space_id="SYN", source_type="s4hana_cds_synthetic",
        entity_name=mid, display_name=mid, description=mid,
        fields=[*measures, *dims], measures=measures, dimensions=dims,
        time_dimensions=[], kpi_suitable_measures=measures, relationships=[],
        summary={
            "total_fields": len(measures) + len(dims),
            "measure_count": len(measures),
            "kpi_suitable_measure_count": len(measures),
            "hidden_measure_count": 0,
            "dimension_count": len(dims),
            "time_dimension_count": 0,
            "hierarchy_count": 0,
        },
    )


class TestGlobalHeatmapIntelligence(unittest.TestCase):
    def setUp(self):
        self.designer = LLMDashboardDesigner()

    def test_01_margin_percentage_uses_margin_bands(self):
        m = _meas("GrossMarginPct", "Gross Margin %", Additivity.NON_ADDITIVE, sem="percentage", agg="AVG", unit="%")
        cfg = build_heatmap_conditional_formatting("Gross Margin % by Org x Category", [m])
        self.assertEqual(cfg["mode"], "threshold_bands")
        self.assertEqual(cfg["source"], "semantic_margin_pct")
        self.assertEqual(cfg["direction"], "higher_is_better")
        self.assertFalse(cfg["fabricates_targets"])
        self.assertEqual(len(cfg["bands"]), 3)

    def test_02_return_rate_uses_inverse_adverse_bands(self):
        m = _meas("ReturnRate", "Return Rate %", Additivity.NON_ADDITIVE, sem="percentage", agg="AVG", unit="%")
        cfg = build_heatmap_conditional_formatting("Return Rate by Region x Product", [m])
        self.assertEqual(cfg["mode"], "threshold_bands")
        self.assertEqual(cfg["source"], "semantic_adverse_rate")
        self.assertEqual(cfg["direction"], "lower_is_better")

    def test_03_revenue_never_reuses_margin_thresholds(self):
        m = _meas("NetAmount", "Net Revenue", crcy="TransactionCurrency")
        cfg = build_heatmap_conditional_formatting("Net Revenue by Country x Material Group", [m])
        self.assertEqual(cfg["mode"], "adaptive_sequential")
        self.assertNotEqual(cfg["source"], "semantic_margin_pct")
        self.assertFalse(cfg["fabricates_targets"])

    def test_04_cost_and_duration_use_inverse_adaptive_quantile(self):
        cost = _meas("CostAmount", "Cost Amount", crcy="TransactionCurrency")
        dur = _meas("FulfillmentDays", "Fulfillment Days", Additivity.NON_ADDITIVE, sem="duration", agg="AVG", unit="days")
        c_cfg = build_heatmap_conditional_formatting("Cost by Plant x Category", [cost])
        d_cfg = build_heatmap_conditional_formatting("Fulfillment Cycle Days by Office x Carrier", [dur])
        self.assertEqual(c_cfg["mode"], "adaptive_quantile")
        self.assertEqual(c_cfg["direction"], "lower_is_better")
        self.assertEqual(d_cfg["mode"], "adaptive_quantile")
        self.assertEqual(d_cfg["direction"], "lower_is_better")

    def test_05_variance_mode_uses_diverging_scale(self):
        m = _meas("NetAmount", "Net Revenue", crcy="TransactionCurrency")
        cfg = build_heatmap_conditional_formatting("YoY Variance by Region x Group", [m], is_variance_view=True)
        self.assertEqual(cfg["mode"], "diverging")
        self.assertEqual(cfg["color_scale"], "diverging")
        self.assertEqual(cfg["center_value"], 0.0)

    def test_06_user_thresholds_override_defaults(self):
        m = _meas("ServiceScore", "Service Score", sem="numeric")
        custom = [{"label": "Low", "max": 50, "color": "#F5CDD1"}, {"label": "High", "min": 50, "color": "#CBEAD9"}]
        cfg = build_heatmap_conditional_formatting("Service Score Matrix", [m], user_thresholds=custom)
        self.assertEqual(cfg["source"], "user_configured")
        self.assertEqual(cfg["bands"], custom)

    def test_07_auto_attached_to_every_heatmap_and_not_other_charts(self):
        model = _model(
            "SYN_PROCUREMENT",
            [_meas("SpendAmount", "Total Spend", crcy="USD"), _meas("LeadTimeDays", "Lead Time Days", Additivity.NON_ADDITIVE, sem="duration", agg="AVG", unit="days")],
            [_dim("Supplier", "Supplier", DimensionCategory.PARTNER), _dim("Category", "Category", DimensionCategory.PRODUCT)],
        )
        hm1 = LLMDashboardComponent(
            component_id="hm_1", component_type="heatmap", analytical_purpose="Spend intensity matrix",
            title="Spend by Supplier x Category", source_model_id=model.model_id,
            measures=["SpendAmount"], dimensions=["Supplier", "Category"],
            row_dimensions=["Supplier"], column_dimensions=["Category"], col_span=6,
        )
        hm2 = LLMDashboardComponent(
            component_id="hm_2", component_type="chart", chart_type="heat_map", analytical_purpose="Lead time matrix",
            title="Lead Time Days by Supplier x Category", source_model_id=model.model_id,
            measures=["LeadTimeDays"], dimensions=["Supplier", "Category"],
            row_dimensions=["Supplier"], column_dimensions=["Category"], col_span=6,
        )
        bar = LLMDashboardComponent(
            component_id="b_1", component_type="chart", chart_type="bar_column", analytical_purpose="Supplier spend ranking",
            title="Top Suppliers", source_model_id=model.model_id,
            measures=["SpendAmount"], dimensions=["Supplier"], col_span=6,
        )
        sec = LLMDashboardSection(section_id="s1", section_title="S", row_index=0, layout_rationale="test", components=[hm1, hm2, bar])
        issues = []
        out = self.designer._validate_analytical_quality([sec], {model.model_id: model}, issues)
        comps = {c.component_id: c for s in out for c in s.components}
        self.assertIsNotNone(comps["hm_1"].conditional_formatting)
        self.assertEqual(comps["hm_1"].conditional_formatting["mode"], "adaptive_sequential")
        self.assertIsNotNone(comps["hm_2"].conditional_formatting)
        self.assertEqual(comps["hm_2"].conditional_formatting["mode"], "adaptive_quantile")
        self.assertEqual(comps["hm_2"].conditional_formatting["direction"], "lower_is_better")
        self.assertIsNone(comps["b_1"].conditional_formatting)


if __name__ == "__main__":
    unittest.main()
