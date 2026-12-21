import unittest
from adapters import CDSConsumptionViewAdapter, CDSMetadataExtractionService
from agents.classifier import classify_model
from agents.cds_data_service import (
    CDSDataPreviewService,
    SyntheticBusinessDataGenerator,
    LlmDataSharingPolicy,
)
from agents.cds_understanding import CDSDataUnderstandingEngine
from agents.kpi_recommender import recommend_kpis
from agents.kpi_scoring import (
    KPIRecommendationScorer,
    KPIDefinitionValidator,
    CustomKPIService,
    CustomKpiInput,
)
from agents.wireframe_builder import build_demo_wireframe
from agents.sac_blueprint_generator import SACBlueprintGenerator


class TestCDSWorkflow(unittest.TestCase):
    def setUp(self):
        self.adapter = CDSConsumptionViewAdapter()
        self.extractor = CDSMetadataExtractionService(self.adapter)
        self.preview_svc = CDSDataPreviewService(self.adapter)
        self.synth_gen = SyntheticBusinessDataGenerator()
        self.understanding_eng = CDSDataUnderstandingEngine()
        self.scorer = KPIRecommendationScorer()
        self.validator = KPIDefinitionValidator()
        self.custom_svc = CustomKPIService()
        self.bp_gen = SACBlueprintGenerator()

    def test_01_cds_discovery_and_filtering(self):
        views = self.adapter.list_views()
        self.assertGreaterEqual(len(views), 3)
        sd_views = self.adapter.list_views(business_area="Sales & Distribution")
        self.assertTrue(any(v.cds_technical_name == "C_SALESORDERITEMQRY" for v in sd_views))
        search_views = self.adapter.list_views(search="billing")
        self.assertTrue(any(v.cds_technical_name == "C_BILLINGDOCUMENTITEMQRY" for v in search_views))

    def test_02_metadata_and_ddl_limitation(self):
        pkg = self.extractor.extract_package("C_SALESORDERITEMQRY")
        self.assertFalse(pkg.ddl_source_available)
        self.assertIn("OData", pkg.ddl_source_limitation)
        classified = classify_model(pkg.metadata)
        self.assertGreaterEqual(len(classified.measures), 5)
        self.assertGreaterEqual(len(classified.time_dimensions), 2)

    def test_03_20_actual_70_synthetic_and_privacy_masking(self):
        pkg = self.extractor.extract_package("C_SALESORDERITEMQRY")
        classified = classify_model(pkg.metadata)
        actual, origin, is_live = self.preview_svc.retrieve_actual_records(classified, limit=20, seed=42)
        self.assertEqual(len(actual), 20)
        self.assertFalse(is_live)
        self.assertTrue(all(r["__lineage"] == "actual" for r in actual))

        privacy = self.preview_svc.apply_privacy_policy(actual, classified, LlmDataSharingPolicy())
        self.assertEqual(privacy["llm_rows_exposed"], 0)
        self.assertIn("SoldToParty", privacy["masked_fields"])

        synth = self.synth_gen.generate_from_actual(actual, classified, count=70, seed=42)
        self.assertEqual(len(synth), 70)
        self.assertTrue(all(r["__lineage"] == "synthetic" for r in synth))
        self.assertEqual(len(actual) + len(synth), 90)

        # Reproducible seed check
        synth2 = self.synth_gen.generate_from_actual(actual, classified, count=70, seed=42)
        self.assertEqual(synth[0]["NetAmount"], synth2[0]["NetAmount"])

    def test_04_data_understanding_and_100pt_kpi_scoring(self):
        pkg = self.extractor.extract_package("C_SALESORDERITEMQRY")
        classified = classify_model(pkg.metadata)
        actual, _, _ = self.preview_svc.retrieve_actual_records(classified, limit=20, seed=42)
        und = self.understanding_eng.analyze(classified, actual)
        self.assertGreater(und.data_quality_score, 90.0)
        self.assertGreater(len(und.discovered_relationships), 0)

        kpi_resp = recommend_kpis(classified, 5, 6)
        scored = self.scorer.score_all(kpi_resp.kpis, classified, und, actual)
        self.assertGreaterEqual(len(scored), 5)
        scores = [s.score for s in scored]
        self.assertEqual(scores, sorted(scores, reverse=True))
        self.assertTrue(all(0 <= sc <= 100 for sc in scores))

    def test_05_kpi_editing_custom_kpi_and_formula_validation(self):
        pkg = self.extractor.extract_package("C_SALESORDERITEMQRY")
        classified = classify_model(pkg.metadata)
        actual, _, _ = self.preview_svc.retrieve_actual_records(classified, limit=20, seed=42)

        valid_in = CustomKpiInput(
            kpi_name="Gross Margin %",
            primary_measure="NetAmount",
            secondary_measure="CostAmount",
            aggregation="RATIO",
            formula="(NetAmount - CostAmount) / NetAmount * 100",
            unit="%",
            format_hint="percent",
        )
        scored, res = self.custom_svc.build_scored_custom_kpi(valid_in, classified, actual)
        self.assertTrue(res.is_valid)
        self.assertIsNotNone(res.calculated_actual_value)
        self.assertGreater(res.calculated_actual_value, 0.0)

        bad_in = CustomKpiInput(
            kpi_name="Invalid KPI",
            primary_measure="NonExistentMeasure",
            aggregation="SUM",
        )
        bad_res = self.validator.validate(bad_in, classified, actual)
        self.assertFalse(bad_res.is_valid)
        self.assertGreater(len(bad_res.errors), 0)

    def test_06_wireframe_and_sac_blueprint_generation(self):
        pkg = self.extractor.extract_package("C_SALESORDERITEMQRY")
        classified = classify_model(pkg.metadata)
        kpi_resp = recommend_kpis(classified, 5, 6)
        wf = build_demo_wireframe(classified, kpi_resp.kpis)
        bp = self.bp_gen.generate(classified, kpi_resp.kpis, wf, wf.filters)

        self.assertEqual(bp["blueprintVersion"], "2.0.0")
        self.assertEqual(bp["dashboard"]["sourceTechnicalName"], "C_SALESORDERITEMQRY")
        self.assertGreater(len(bp["widgets"]), 6)

        for w in bp["widgets"]:
            self.assertIn("x", w["position"])
            self.assertIn("y", w["position"])
            self.assertIn("width", w["position"])
            self.assertIn("height", w["position"])
            self.assertIn("zIndex", w["position"])
            self.assertTrue(w["style"]["backgroundColor"].startswith("#"))
            self.assertIn(w["sacCompatibility"]["status"], ("native", "limited", "manual", "unsupported"))


if __name__ == "__main__":
    unittest.main()
