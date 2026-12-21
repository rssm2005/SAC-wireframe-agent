import unittest
from adapters import CDSConsumptionViewAdapter, CDSMetadataExtractionService
from agents.classifier import classify_model
from agents.cds_data_service import CDSDataPreviewService
from agents.cds_understanding import CDSDataUnderstandingEngine
from agents.kpi_recommender import recommend_kpis
from agents.kpi_scoring import KPIRecommendationScorer
from agents.cds_multi_model import (
    ChartRecommendationService,
    CrossModelAnalyzer,
    MultiDashboardGenerator,
    UserDashboardConfig,
    UserDashboardWidgetConfig,
)


FIVE_MODELS = [
    "C_SALESORDERITEMQRY",
    "C_BILLINGDOCUMENTITEMQRY",
    "C_PURCHASEORDERITEMQRY",
    "C_CUSTOMERANALYTICSQRY",
    "C_PRODUCTPERFORMANCEQRY",
]


class TestMultiCDSWorkflow(unittest.TestCase):
    def setUp(self):
        self.adapter = CDSConsumptionViewAdapter()
        self.extractor = CDSMetadataExtractionService(self.adapter)
        self.preview = CDSDataPreviewService(self.adapter)
        self.understanding = CDSDataUnderstandingEngine()
        self.scorer = KPIRecommendationScorer()
        self.chart_svc = ChartRecommendationService()
        self.cross = CrossModelAnalyzer()
        self.dash_gen = MultiDashboardGenerator()

    def test_01_five_models_discovered_and_analyzed_independently(self):
        views = self.adapter.list_views()
        found_ids = {v.cds_technical_name for v in views}
        for mid in FIVE_MODELS:
            self.assertIn(mid, found_ids)

        models_by_id = {}
        kpis_by_id = {}
        charts_by_id = {}
        for mid in FIVE_MODELS:
            pkg = self.extractor.extract_package(mid)
            cm = classify_model(pkg.metadata)
            actual, _, _ = self.preview.retrieve_actual_records(cm, limit=20, seed=42)
            und = self.understanding.analyze(cm, actual)
            kpi_resp = recommend_kpis(cm, 5, 6)
            scored = self.scorer.score_all(kpi_resp.kpis, cm, und, actual)
            charts = self.chart_svc.recommend(cm, und, max_charts=6)

            self.assertGreaterEqual(len(scored), 4, f"{mid} should have >=4 KPIs")
            self.assertGreaterEqual(len(charts), 3, f"{mid} should have >=3 charts")
            self.assertTrue(all(c.source_model_id == mid for c in charts))
            models_by_id[mid] = cm
            kpis_by_id[mid] = scored
            charts_by_id[mid] = charts

        # Cross-model relationship discovery
        rels = self.cross.analyze(list(models_by_id.values()))
        self.assertEqual(len(rels), 10)  # 5 choose 2 = 10 pairs
        valid_rels = [r for r in rels if r.validation_status in ("valid", "warning")]
        self.assertGreater(len(valid_rels), 0)

        # Option A: 5 independent dashboards
        opt_a_configs = [
            UserDashboardConfig(
                dashboard_id=f"dash_{mid.lower()}",
                name=f"{mid} Dashboard",
                layout_mode="per_model",
                widgets=[
                    UserDashboardWidgetConfig(
                        widget_id=f"{mid}_k0",
                        kind="kpi",
                        source_model_id=mid,
                        kpi=kpis_by_id[mid][0].kpi.model_dump(),
                    ),
                    UserDashboardWidgetConfig(
                        widget_id=f"{mid}_c0",
                        kind="chart",
                        source_model_id=mid,
                        chart=charts_by_id[mid][0].model_dump(),
                    ),
                ],
            )
            for mid in FIVE_MODELS
        ]
        gen_a = self.dash_gen.generate_dashboards(opt_a_configs, models_by_id, valid_rels)
        self.assertEqual(len(gen_a), 5)
        for d in gen_a:
            self.assertEqual(d["blueprint"]["dashboard"]["widgetCount"], 2)

        # Option B: Consolidated dashboard across compatible models (Sales + Customer)
        cons_cfg = UserDashboardConfig(
            dashboard_id="dash_cons",
            name="Sales + Customer Consolidated",
            layout_mode="consolidated",
            widgets=[
                UserDashboardWidgetConfig(
                    widget_id="w1",
                    kind="kpi",
                    source_model_id="C_SALESORDERITEMQRY",
                    kpi=kpis_by_id["C_SALESORDERITEMQRY"][0].kpi.model_dump(),
                ),
                UserDashboardWidgetConfig(
                    widget_id="w2",
                    kind="chart",
                    source_model_id="C_CUSTOMERANALYTICSQRY",
                    chart=charts_by_id["C_CUSTOMERANALYTICSQRY"][0].model_dump(),
                ),
            ],
        )
        gen_b = self.dash_gen.generate_dashboards([cons_cfg], models_by_id, valid_rels)
        self.assertEqual(len(gen_b), 1)
        self.assertEqual(sorted(gen_b[0]["source_models"]), ["C_CUSTOMERANALYTICSQRY", "C_SALESORDERITEMQRY"])

        # Reject combining models without accepted relationship
        with self.assertRaises(ValueError):
            self.dash_gen.generate_dashboards([cons_cfg], models_by_id, [])


if __name__ == "__main__":
    unittest.main()
