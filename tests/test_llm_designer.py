import unittest
from adapters import CDSMetadataExtractionService
from agents.classifier import classify_model
from agents.cds_data_service import CDSDataPreviewService
from agents.cds_understanding import CDSDataUnderstandingEngine
from agents.llm_dashboard_designer import LLMDashboardDesigner


class TestLLMDashboardDesigner(unittest.TestCase):
    def setUp(self):
        self.extractor = CDSMetadataExtractionService()
        self.preview = CDSDataPreviewService()
        self.und = CDSDataUnderstandingEngine()
        self.designer = LLMDashboardDesigner()

    def _design_for(self, model_id):
        pkg = self.extractor.extract_package(model_id)
        cm = classify_model(pkg.metadata)
        actual, _, _ = self.preview.retrieve_actual_records(cm, limit=20, seed=42)
        report = self.und.analyze(cm, actual)
        bp = self.designer.design([cm], {model_id: report})
        return bp

    def test_distinct_dynamic_layouts_across_five_cds_models(self):
        bps = {
            mid: self._design_for(mid)
            for mid in [
                "C_SALESORDERITEMQRY",
                "C_BILLINGDOCUMENTITEMQRY",
                "C_CUSTOMERANALYTICSQRY",
                "C_PRODUCTPERFORMANCEQRY",
                "C_PURCHASEORDERITEMQRY",
            ]
        }

        # Verify ZERO business rows transmitted to LLM for every model
        for mid, bp in bps.items():
            self.assertEqual(bp.llm_isolation.data_rows_sent_to_llm, 0, mid)
            self.assertFalse(bp.llm_isolation.prompt_contains_sample_records, mid)
            self.assertGreater(len(bp.sections), 0, mid)
            self.assertTrue(bp.design_summary, mid)

        # Verify layouts are GENUINELY DIFFERENT (spans & component types vary by model!)
        signatures = {}
        for mid, bp in bps.items():
            sig = tuple(
                tuple((c.component_type, c.col_span) for c in s.components)
                for s in bp.sections
            )
            signatures[mid] = sig

        self.assertEqual(len(set(signatures.values())), 5, f"Expected 5 distinct layouts, got: {signatures}")

        # Verify billing model puts reconciliation/table FIRST
        bill_first = bps["C_BILLINGDOCUMENTITEMQRY"].sections[0].components[0]
        self.assertEqual(bill_first.component_type, "reconciliation_table")

        # Verify sales model includes heatmap + 2+3+1 rhythm
        sales_types = [c.component_type for s in bps["C_SALESORDERITEMQRY"].sections for c in s.components]
        self.assertIn("heatmap", sales_types)
        self.assertIn("scorecard", sales_types)

        # Verify procurement uses full-width 12-col combo trend
        po_first = bps["C_PURCHASEORDERITEMQRY"].sections[0].components[0]
        self.assertEqual(po_first.col_span, 12)

        # Verify dynamic KPI counts & dynamic balanced filter layouts (no fixed 6/18 slot caps!)
        kpi_counts = {mid: len(bp.kpis) for mid, bp in bps.items()}
        filter_counts = {mid: len(bp.filters) for mid, bp in bps.items()}
        self.assertGreater(len(set(kpi_counts.values())), 1, f"Expected varying KPI counts, got: {kpi_counts}")
        self.assertGreater(len(set(filter_counts.values())), 1, f"Expected varying filter counts, got: {filter_counts}")
        for mid, bp in bps.items():
            self.assertGreater(len(bp.filters), 0, mid)
            self.assertEqual(bp.blueprint_version, "3.1.0")
            self.assertGreaterEqual(bp.filter_layout.columns_desktop, 1)
            self.assertLessEqual(bp.filter_layout.columns_desktop, 6)
            # Zero N/A placeholders: every filter field must exist in model metadata
            pkg = self.extractor.extract_package(mid)
            real_dims = {f.technical_name for f in pkg.metadata.fields}
            for flt in bp.filters:
                self.assertIn(flt.field, real_dims)


if __name__ == "__main__":
    unittest.main()
