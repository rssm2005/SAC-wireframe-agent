"""
Comparative Analytics Test Suite (12 scenarios).

Covers:
  1. Positive revenue growth (favorable green)
  2. Negative revenue growth (unfavorable red)
  3. Increased costs (unfavorable red)
  4. Improved margins (favorable green, pp suffix)
  5. Declining return rates (favorable green, pp suffix)
  6. Percentage-point variance (distinct from % change)
  7. Zero baseline (safe handling, no division error)
  8. Missing historical data (unavailable, no indicator)
  9. Missing targets (unavailable, no indicator)
 10. Mixed currencies (rejected safely)
 11. Heatmap comparisons (CY vs PY using aggregated base measures)
 12. Current vs previous-period trends on real 160-row C_BILLINGDOCUMENTITEMQRY demo data
"""

import unittest

from agents.cds_billing_mock_data import generate_billing_mock_records
from agents.comparative_analytics import (
    COLOR_FAVORABLE,
    COLOR_UNFAVORABLE,
    build_comparative_heatmap_cells,
    evaluate_comparison,
    percentage_point_variance,
    percentage_variance,
)


class TestComparativeAnalytics(unittest.TestCase):
    def test_01_positive_revenue_growth(self):
        r = evaluate_comparison("Net Revenue", 113.4, 100.0)
        self.assertEqual(r.status, "favorable")
        self.assertEqual(r.color, COLOR_FAVORABLE)
        self.assertEqual(r.formatted_variance, "+13.4%")

    def test_02_negative_revenue_growth(self):
        r = evaluate_comparison("Net Revenue", 91.6, 100.0)
        self.assertEqual(r.status, "unfavorable")
        self.assertEqual(r.color, COLOR_UNFAVORABLE)
        self.assertEqual(r.formatted_variance, "-8.4%")

    def test_03_increased_costs_unfavorable(self):
        r = evaluate_comparison("Cost Amount", 120.0, 100.0)
        self.assertEqual(r.direction, "lower_is_better")
        self.assertEqual(r.status, "unfavorable")
        self.assertEqual(r.color, COLOR_UNFAVORABLE)
        self.assertEqual(r.formatted_variance, "+20.0%")

    def test_04_improved_margin_pp(self):
        r = evaluate_comparison("Gross Margin %", 40.9, 39.9, is_percentage=True)
        self.assertEqual(r.status, "favorable")
        self.assertEqual(r.color, COLOR_FAVORABLE)
        self.assertEqual(r.formatted_variance, "+1.0 pp")

    def test_05_declining_return_rate_favorable(self):
        r = evaluate_comparison("Return Rate %", 3.2, 4.5, is_percentage=True)
        self.assertEqual(r.direction, "lower_is_better")
        self.assertEqual(r.status, "favorable")
        self.assertEqual(r.color, COLOR_FAVORABLE)
        self.assertEqual(r.formatted_variance, "-1.3 pp")

    def test_06_pp_distinct_from_pct(self):
        # Going from 10% to 12% is +2.0 pp (NOT +20.0%)
        self.assertEqual(percentage_point_variance(12.0, 10.0), 2.0)
        self.assertEqual(percentage_variance(12.0, 10.0), 20.0)
        r = evaluate_comparison("Discount %", 12.0, 10.0, is_percentage=True)
        self.assertEqual(r.formatted_variance, "+2.0 pp")
        self.assertIsNone(r.percentage_variance)

    def test_07_zero_baseline_safe(self):
        r = evaluate_comparison("Net Revenue", 500.0, 0.0)
        self.assertFalse(r.has_comparison)
        self.assertEqual(r.status, "unavailable")
        self.assertIsNone(r.percentage_variance)
        self.assertIsNone(r.color)

    def test_08_missing_historical_data(self):
        r = evaluate_comparison("Net Revenue", 500.0, None)
        self.assertFalse(r.has_comparison)
        self.assertEqual(r.status, "unavailable")
        self.assertEqual(r.formatted_variance, "")

    def test_09_missing_target(self):
        r = evaluate_comparison("Target Attainment %", 95.0, None, is_percentage=True)
        self.assertFalse(r.has_comparison)
        self.assertEqual(r.status, "unavailable")

    def test_10_mixed_currencies_rejected(self):
        r = evaluate_comparison(
            "Net Revenue", 100.0, 90.0, currency_actual="USD", currency_baseline="INR"
        )
        self.assertFalse(r.has_comparison)
        self.assertEqual(r.status, "unavailable")
        self.assertIn("currency", r.formatted_variance.lower())

    def test_11_heatmap_comparative_margin_cells(self):
        sample = [
            {"ProductCategory": "Valves", "Region": "East", "CalendarYear": "2025", "NetAmount": 100.0, "CostAmount": 60.1},
            {"ProductCategory": "Valves", "Region": "East", "CalendarYear": "2026", "NetAmount": 200.0, "CostAmount": 118.2},
        ]
        cells = build_comparative_heatmap_cells(
            sample, "ProductCategory", "Region", "NetAmount",
            cost_measure="CostAmount", period_dim="CalendarYear",
            current_period="2026", baseline_period="2025",
        )
        self.assertEqual(len(cells), 1)
        c = cells[0]
        self.assertAlmostEqual(c.actual, 40.9, places=1)
        self.assertAlmostEqual(c.baseline, 39.9, places=1)
        self.assertEqual(c.variance_label, "+1.0 pp")
        self.assertEqual(c.status, "favorable")

    def test_12_real_160_billing_cy_vs_py_heatmap(self):
        rows = generate_billing_mock_records(160, seed=42)
        cells = build_comparative_heatmap_cells(
            rows, "ProductCategory", "SalesOrganization", "NetAmount",
            cost_measure="CostAmount", period_dim="CalendarYear",
            current_period="2026", baseline_period="2025",
        )
        self.assertGreater(len(cells), 0)
        with_cmp = [c for c in cells if c.baseline is not None and c.variance_label.endswith("pp")]
        self.assertGreater(len(with_cmp), 0)
        for c in with_cmp:
            self.assertIn(c.status, ("favorable", "unfavorable", "neutral"))


if __name__ == "__main__":
    unittest.main()
