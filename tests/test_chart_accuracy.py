"""
Phase 2 Chart Accuracy Evaluation Suite (synthetic metadata only).

Tests semantic analytical quality of LLMDashboardDesigner._validate_analytical_quality()
and live/reasoning blueprint validation across 10 analytical scenarios:
  1. Time-series analysis
  2. Top-N ranking
  3. Category composition
  4. Two-dimensional heatmaps
  5. Financial comparisons
  6. Mixed currency measures
  7. Quantity with different units
  8. Detailed reconciliation tables
  9. Models with very few dimensions
 10. Models with many measures but no date field

Evaluates semantically (NOT hardcoded layouts or chart counts).
"""

import unittest

from agents.classifier import (
    Additivity,
    ClassifiedField,
    ClassifiedModel,
    ClassifiedRole,
    DimensionCategory,
)
from agents.llm_dashboard_designer import (
    LLMDashboardComponent,
    LLMDashboardDesigner,
    LLMDashboardSection,
)
from agents.semantic_intelligence import (
    check_unit_compatibility,
    classify_measure_semantics,
    discover_valid_derived_kpis,
    validate_dimension_grain,
)
from utils.sac_visualization_registry import SAC_VERIFIED_WIDGETS


EXPLANATION_FIELDS = (
    "analytical_question",
    "business_purpose",
    "chart_selection_reason",
    "measure_semantics",
    "dimension_semantics",
    "aggregation_reason",
    "unit_compatibility",
    "expected_insight",
)


def _meas(name, label, additivity=Additivity.ADDITIVE, sem="amount", agg="SUM", unit=None, crcy=None, ufield=None):
    return ClassifiedField(
        technical_name=name,
        label=label,
        data_type="decimal",
        role=ClassifiedRole.MEASURE,
        additivity=additivity,
        semantic_type=sem,
        aggregation=agg,
        unit=unit,
        currency_field=crcy,
        unit_field=ufield,
        kpi_suitable=True,
    )


def _dim(name, label, cat=DimensionCategory.OTHER, dtype="string"):
    return ClassifiedField(
        technical_name=name,
        label=label,
        data_type=dtype,
        role=ClassifiedRole.DIMENSION,
        dimension_category=cat,
    )


def _model(mid, measures, dims, tdims=None):
    tdims = tdims or []
    return ClassifiedModel(
        model_id=mid,
        space_id="SYNTHETIC_SPACE",
        source_type="s4hana_cds_synthetic",
        entity_name=mid,
        display_name=mid,
        description=f"Synthetic metadata model {mid}",
        fields=[*measures, *dims, *tdims],
        measures=measures,
        dimensions=dims,
        time_dimensions=tdims,
        kpi_suitable_measures=measures,
        relationships=[],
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


class TestChartAccuracySuite(unittest.TestCase):
    def setUp(self):
        self.designer = LLMDashboardDesigner()

    def _run_validator(self, model, components):
        issues = []
        sec = LLMDashboardSection(
            section_id="sec_eval",
            section_title="Eval Section",
            row_index=0,
            layout_rationale="Semantic accuracy check",
            components=components,
        )
        out = self.designer._validate_analytical_quality([sec], {model.model_id: model}, issues)
        flat = [c for s in out for c in s.components]
        return flat, issues

    def _assert_explanations_and_sac(self, comps):
        for c in comps:
            for fld in EXPLANATION_FIELDS:
                self.assertTrue(bool(getattr(c, fld, "").strip()), f"Missing {fld} on {c.title}")
            self.assertGreaterEqual(c.col_span, 1)
            self.assertLessEqual(c.col_span, 12)
            if c.component_type == "chart":
                self.assertIn(c.chart_type, SAC_VERIFIED_WIDGETS)

    def test_01_time_series_analysis(self):
        m = _model(
            "SYN_TIME_SERIES",
            [_meas("NetRevenue", "Net Revenue", crcy="Currency")],
            [_dim("SalesOrg", "Sales Org", DimensionCategory.ORGANIZATION)],
            [_dim("YearMonth", "Year-Month", DimensionCategory.TIME, "string")],
        )
        c = LLMDashboardComponent(
            component_id="c1", component_type="chart", analytical_purpose="Monthly revenue trend",
            title="Monthly Revenue", source_model_id=m.model_id,
            measures=["NetRevenue"], dimensions=["YearMonth"], chart_type="line", col_span=8,
        )
        out, _ = self._run_validator(m, [c])
        self.assertEqual(len(out), 1)
        self.assertEqual(out[0].chart_type, "line")
        self._assert_explanations_and_sac(out)

    def test_02_top_n_ranking(self):
        m = _model(
            "SYN_RANKING",
            [_meas("OrderValue", "Order Value", crcy="Currency")],
            [_dim("Customer", "Customer", DimensionCategory.PARTNER)],
        )
        c = LLMDashboardComponent(
            component_id="c2", component_type="chart", analytical_purpose="Customer revenue ranking",
            title="Top Customers by Order Value", source_model_id=m.model_id,
            measures=["OrderValue"], dimensions=["Customer"], chart_type="bar_column", col_span=6,
        )
        out, _ = self._run_validator(m, [c])
        self.assertEqual(out[0].chart_type, "bar_column")
        self._assert_explanations_and_sac(out)

    def test_03_category_composition_deduplicates_redundant_donuts(self):
        m = _model(
            "SYN_COMPOSITION",
            [_meas("NetAmount", "Net Amount", crcy="Currency")],
            [
                _dim("Channel", "Distribution Channel", DimensionCategory.ORGANIZATION),
                _dim("Division", "Division", DimensionCategory.PRODUCT),
            ],
        )
        c1 = LLMDashboardComponent(
            component_id="d1", component_type="chart", analytical_purpose="Channel mix share",
            title="Net Amount by Channel", source_model_id=m.model_id,
            measures=["NetAmount"], dimensions=["Channel"], chart_type="donut", col_span=4,
        )
        c2 = LLMDashboardComponent(
            component_id="d2", component_type="chart", analytical_purpose="Division mix share",
            title="Net Amount by Division", source_model_id=m.model_id,
            measures=["NetAmount"], dimensions=["Division"], chart_type="donut", col_span=4,
        )
        out, issues = self._run_validator(m, [c1, c2])
        donuts = [c for c in out if c.chart_type == "donut"]
        self.assertEqual(len(donuts), 1)
        self.assertTrue(any("redundant donut" in i.lower() for i in issues))
        self._assert_explanations_and_sac(out)

    def test_04_two_dimensional_heatmap_and_invalid_single_dim_downgrade(self):
        m = _model(
            "SYN_HEATMAP",
            [_meas("MarginPct", "Gross Margin %", Additivity.NON_ADDITIVE, sem="rate", agg="AVG", unit="%")],
            [
                _dim("Region", "Region", DimensionCategory.GEOGRAPHY),
                _dim("ProductGroup", "Product Group", DimensionCategory.PRODUCT),
            ],
        )
        valid_hm = LLMDashboardComponent(
            component_id="h1", component_type="heatmap", analytical_purpose="Margin matrix",
            title="Margin by Region x Product", source_model_id=m.model_id,
            measures=["MarginPct"], dimensions=["Region", "ProductGroup"],
            row_dimensions=["Region"], column_dimensions=["ProductGroup"], aggregation="SUM", col_span=6,
        )
        bad_hm = LLMDashboardComponent(
            component_id="h2", component_type="heatmap", analytical_purpose="Single dim margin",
            title="Margin by Region only", source_model_id=m.model_id,
            measures=["MarginPct"], dimensions=["Region"], row_dimensions=["Region"], col_span=6,
        )
        out, issues = self._run_validator(m, [valid_hm, bad_hm])
        self.assertEqual(out[0].component_type, "heatmap")
        self.assertEqual(out[0].aggregation, "RECALCULATE_FROM_BASE")  # Profit margin % must recalculate from base!
        self.assertEqual(out[1].component_type, "chart")
        self.assertEqual(out[1].chart_type, "bar_column")
        self.assertTrue(any("non-additive" in i.lower() for i in issues))
        self.assertTrue(any("downgraded heatmap" in i.lower() for i in issues))
        self._assert_explanations_and_sac(out)

    def test_05_financial_comparison_incompatible_units_auto_dual_axis(self):
        m = _model(
            "SYN_FIN_DUAL",
            [
                _meas("NetAmount", "Net Amount", sem="amount", crcy="Currency"),
                _meas("OrderQuantity", "Order Quantity", sem="quantity", ufield="Unit"),
            ],
            [_dim("YearMonth", "Year-Month", DimensionCategory.TIME)],
        )
        c = LLMDashboardComponent(
            component_id="f1", component_type="chart", analytical_purpose="Value vs quantity trend",
            title="Net Amount vs Quantity", source_model_id=m.model_id,
            measures=["NetAmount", "OrderQuantity"], dimensions=["YearMonth"], chart_type="bar_column", col_span=8,
        )
        out, issues = self._run_validator(m, [c])
        self.assertEqual(out[0].chart_type, "combination_column_line")
        self.assertIn("dual-axis", out[0].unit_compatibility.lower())
        self.assertTrue(any("dual axis" in i.lower() for i in issues))
        self._assert_explanations_and_sac(out)

    def test_06_mixed_currency_measures_flagged(self):
        m = _model(
            "SYN_MIXED_CRCY",
            [
                _meas("DocAmount", "Document Amount", sem="amount", crcy="TransactionCurrency"),
                _meas("LocalAmount", "Local Amount", sem="amount", crcy="CompanyCodeCurrency"),
            ],
            [_dim("CompanyCode", "Company Code", DimensionCategory.ORGANIZATION)],
        )
        c = LLMDashboardComponent(
            component_id="mc1", component_type="chart", analytical_purpose="Compare doc vs local currency",
            title="Doc vs Local Amount", source_model_id=m.model_id,
            measures=["DocAmount", "LocalAmount"], dimensions=["CompanyCode"], chart_type="bar_column", col_span=6,
        )
        out, issues = self._run_validator(m, [c])
        self.assertIn("mixed currency", out[0].unit_compatibility.lower())
        self.assertTrue(any("incompatibility" in i.lower() for i in issues))
        self._assert_explanations_and_sac(out)

    def test_07_quantity_with_different_units_flagged(self):
        m = _model(
            "SYN_DIFF_UOM",
            [
                _meas("WeightKg", "Weight", sem="quantity", ufield="WeightUnit"),
                _meas("VolumeL", "Volume", sem="quantity", ufield="VolumeUnit"),
            ],
            [_dim("MaterialGroup", "Material Group", DimensionCategory.PRODUCT)],
        )
        c = LLMDashboardComponent(
            component_id="q1", component_type="chart", analytical_purpose="Weight and volume profile",
            title="Weight vs Volume", source_model_id=m.model_id,
            measures=["WeightKg", "VolumeL"], dimensions=["MaterialGroup"], chart_type="bar_column", col_span=6,
        )
        out, issues = self._run_validator(m, [c])
        self.assertIn("incompatible quantity", out[0].unit_compatibility.lower())
        self.assertTrue(any("incompatibility" in i.lower() for i in issues))
        self._assert_explanations_and_sac(out)

    def test_08_detailed_reconciliation_table(self):
        m = _model(
            "SYN_RECON",
            [_meas("GrossAmt", "Gross Amount", crcy="Currency"), _meas("TaxAmt", "Tax Amount", crcy="Currency")],
            [_dim("BillingStatus", "Billing Status", DimensionCategory.STATUS)],
        )
        c = LLMDashboardComponent(
            component_id="t1", component_type="reconciliation_table", analytical_purpose="Status audit reconciliation",
            title="Billing Status Reconciliation", source_model_id=m.model_id,
            measures=["GrossAmt", "TaxAmt"], dimensions=["BillingStatus"], row_dimensions=["BillingStatus"], col_span=12,
        )
        out, _ = self._run_validator(m, [c])
        self.assertEqual(out[0].component_type, "reconciliation_table")
        self.assertEqual(out[0].col_span, 12)
        self._assert_explanations_and_sac(out)

    def test_09_very_few_dimensions_and_semantic_duplicate_drop(self):
        m = _model(
            "SYN_FEW_DIMS",
            [_meas("TotalSpend", "Total Spend", crcy="Currency")],
            [_dim("CostCenter", "Cost Center", DimensionCategory.ORGANIZATION)],
        )
        c1 = LLMDashboardComponent(
            component_id="fd1", component_type="chart", analytical_purpose="Spend by cost center",
            business_purpose="Spend by cost center", title="Spend by Cost Center",
            source_model_id=m.model_id, measures=["TotalSpend"], dimensions=["CostCenter"], chart_type="bar_column", col_span=6,
        )
        c2 = LLMDashboardComponent(
            component_id="fd2", component_type="chart", analytical_purpose="Spend by cost center",
            business_purpose="Spend by cost center", title="Duplicate Spend Chart",
            source_model_id=m.model_id, measures=["TotalSpend"], dimensions=["CostCenter"], chart_type="donut", col_span=6,
        )
        out, issues = self._run_validator(m, [c1, c2])
        self.assertEqual(len(out), 1)
        self.assertTrue(any("semantic duplicate" in i.lower() for i in issues))
        self._assert_explanations_and_sac(out)

    def test_10_many_measures_no_date_field_rejects_line_trend(self):
        m = _model(
            "SYN_NO_DATE",
            [
                _meas("Revenue", "Revenue", crcy="Currency"),
                _meas("Cost", "Cost", crcy="Currency"),
                _meas("Discount", "Discount", crcy="Currency"),
                _meas("Margin", "Margin", crcy="Currency"),
            ],
            [_dim("ProductLine", "Product Line", DimensionCategory.PRODUCT)],
            tdims=[],  # Explicitly NO date dimension!
        )
        c = LLMDashboardComponent(
            component_id="nd1", component_type="chart", analytical_purpose="Product line revenue comparison",
            title="Revenue by Product Line", source_model_id=m.model_id,
            measures=["Revenue"], dimensions=["ProductLine"], chart_type="line", col_span=6,
        )
        out, issues = self._run_validator(m, [c])
        self.assertEqual(out[0].chart_type, "bar_column")
        self.assertTrue(any("no date/time dimension" in i.lower() for i in issues))
        self._assert_explanations_and_sac(out)

    def test_11_semantic_measure_classification_and_weighted_avg(self):
        p_price = classify_measure_semantics(_meas("UnitPrice", "Unit Price", Additivity.NON_ADDITIVE, sem="price", agg="AVG", crcy="Currency"))
        p_pct = classify_measure_semantics(_meas("GrossMarginPct", "Gross Margin %", Additivity.NON_ADDITIVE, sem="percent", agg="AVG", unit="%"))
        p_dur = classify_measure_semantics(_meas("FulfillmentDays", "Fulfillment Days", Additivity.NON_ADDITIVE, sem="duration", agg="AVG", unit="days"))
        p_inv = classify_measure_semantics(_meas("InventoryBalance", "Inventory Balance", Additivity.SEMI_ADDITIVE, sem="quantity", ufield="Unit"))
        self.assertEqual(p_price.recommended_aggregation, "WEIGHTED_AVG")
        self.assertEqual(p_pct.recommended_aggregation, "RECALCULATE_FROM_BASE")
        self.assertEqual(p_dur.recommended_aggregation, "AVG")
        self.assertEqual(p_inv.additivity, "semi_additive")
        self.assertEqual(p_inv.recommended_aggregation, "LAST_NON_EMPTY")

    def test_12_derived_kpi_discovery_and_missing_dependencies(self):
        m_full = _model(
            "SYN_FIN_KPI",
            [
                _meas("NetAmount", "Net Amount", crcy="Currency"),
                _meas("CostAmount", "Cost Amount", crcy="Currency"),
                _meas("OrderQuantity", "Order Quantity", sem="quantity", ufield="Unit"),
            ],
            [_dim("SalesOrg", "Sales Org", DimensionCategory.ORGANIZATION)],
        )
        keys = {k.kpi_key for k in discover_valid_derived_kpis(m_full)}
        self.assertIn("gross_profit", keys)
        self.assertIn("gross_margin_pct", keys)
        self.assertIn("average_selling_price", keys)
        self.assertNotIn("target_attainment", keys)  # No target field in metadata!
        self.assertNotIn("return_rate", keys)        # No returns field in metadata!

    def test_13_dimension_grain_semi_additive_and_double_counting(self):
        inv = _meas("InventoryBalance", "Inventory Balance", Additivity.SEMI_ADDITIVE, sem="quantity", ufield="Unit")
        doc_cnt = _meas("OrderCount", "Order Count", sem="count", agg="SUM")
        t_dim = _dim("YearMonth", "Year-Month", DimensionCategory.TIME)
        doc_dim = _dim("SalesDocumentItem", "Sales Document Item", DimensionCategory.DOCUMENT)
        res_inv = validate_dimension_grain([inv], [t_dim], "SUM")
        self.assertFalse(res_inv.is_valid)
        self.assertTrue(any("semi-additive" in w.lower() for w in res_inv.warnings))
        res_cnt = validate_dimension_grain([doc_cnt], [doc_dim], "SUM")
        self.assertFalse(res_cnt.is_valid)
        self.assertTrue(any("double counting" in w.lower() for w in res_cnt.warnings))

    def test_14_misleading_dual_axis_rejected(self):
        m_usd = _meas("RevenueUSD", "Revenue USD", sem="amount", crcy="USD")
        m_inr = _meas("RevenueINR", "Revenue INR", sem="amount", crcy="INR")
        res = check_unit_compatibility([m_usd, m_inr], shared_dimension_count=1, has_time_dimension=True)
        self.assertEqual(res.status, "incompatible_separate_charts")
        self.assertTrue(res.requires_separate_charts)
        self.assertFalse(res.allows_dual_axis)

    def test_15_discount_in_description_not_misclassified_as_count(self):
        net_field = ClassifiedField(
            technical_name="NetAmount",
            label="Net Amount",
            description="Net order value after discount",
            data_type="decimal",
            role=ClassifiedRole.MEASURE,
            additivity=Additivity.ADDITIVE,
            semantic_type="amount",
            aggregation="SUM",
            currency_field="TransactionCurrency",
            kpi_suitable=True,
        )
        prof = classify_measure_semantics(net_field)
        self.assertEqual(prof.semantic_class, "currency")
        self.assertEqual(prof.recommended_aggregation, "SUM")


if __name__ == "__main__":
    unittest.main()
