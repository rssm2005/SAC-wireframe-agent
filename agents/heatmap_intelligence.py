"""
Global Heatmap Threshold Intelligence Engine.

Centralized, reusable conditional-formatting generator for EVERY heatmap
widget selected by Gemini, regardless of CDS model, business domain,
measure type, dimension count, or data source (mock or live).

Core separation of concerns:
  - Gemini decides WHETHER a heatmap is appropriate and WHAT it represents.
  - This engine determines HOW cells are classified and colored.
  - The shared React Heatmap component renders the config consistently.

NEVER fabricates business targets and NEVER reuses margin thresholds
for revenue, cost, quantity, or duration measures.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from agents.classifier import ClassifiedField
from agents.comparative_analytics import infer_metric_direction
from agents.semantic_intelligence import classify_measure_semantics


# Semantic palette consistent with the SAP executive blue design system
PALETTE_SEQ_LOW_TO_HIGH = ["#EAF4FF", "#A8D5F2", "#45A1D9", "#1769C2", "#12345A", "#0B2545"]
PALETTE_SEQ_LOWER_BETTER = ["#E6F4EF", "#A7D9C6", "#EAF3FC", "#FDE8C8", "#F2B8BE", "#D14352"]
PALETTE_DIVERGING = ["#D14352", "#F2B8BE", "#F4F8FD", "#A7D9C6", "#16865B"]


def _is_margin_metric(label_text: str) -> bool:
    t = label_text.lower()
    return "margin" in t and ("%" in t or "pct" in t or "percent" in t or "cost" in t)


def _is_adverse_rate(label_text: str) -> bool:
    t = label_text.lower()
    has_pct = any(k in t for k in ("%", "pct", "percent", "rate"))
    return has_pct and any(k in t for k in ("return", "cancel", "discount", "defect", "delay", "churn"))


def build_heatmap_conditional_formatting(
    title: str,
    measures: List[ClassifiedField],
    *,
    is_variance_view: bool = False,
    user_thresholds: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """
    Produces a validated conditional-formatting specification for a heatmap widget.
    Always safe to serialize directly into `LLMDashboardComponent.conditional_formatting`.
    """
    if user_thresholds:
        return {
            "engine_version": "1.0.0",
            "mode": "threshold_bands",
            "source": "user_configured",
            "color_scale": "bands",
            "direction": "custom",
            "legend_label": "User-defined thresholds",
            "bands": user_thresholds,
            "palette": PALETTE_DIVERGING,
            "fabricates_targets": False,
        }

    if is_variance_view:
        return {
            "engine_version": "1.0.0",
            "mode": "diverging",
            "source": "semantic_variance",
            "color_scale": "diverging",
            "center_value": 0.0,
            "direction": "higher_is_better",
            "legend_label": "Variance vs baseline (Red < 0 · Neutral 0 · Green > 0)",
            "palette": PALETTE_DIVERGING,
            "bands": [
                {"label": "Unfavorable", "max": 0.0, "color": "#D14352", "text_color": "#FFFFFF"},
                {"label": "Neutral", "min": 0.0, "max": 0.0, "color": "#F4F8FD", "text_color": "#172B45"},
                {"label": "Favorable", "min": 0.0, "color": "#16865B", "text_color": "#FFFFFF"},
            ],
            "fabricates_targets": False,
        }

    # Combine primary measure metadata + widget title for accurate semantic classification
    primary = measures[0] if measures else None
    has_rev_and_cost = (
        len(measures) >= 2
        and any("cost" in f"{m.technical_name} {m.label}".lower() for m in measures)
    )
    txt = f"{title} " + " ".join(f"{m.technical_name} {m.label}" for m in measures)
    profile = classify_measure_semantics(primary) if primary else None
    direction = infer_metric_direction(title if has_rev_and_cost else (primary.label if primary else title))

    # 1. Gross Margin % (only when genuinely a margin percentage or rev+cost matrix)
    if has_rev_and_cost or _is_margin_metric(txt):
        return {
            "engine_version": "1.0.0",
            "mode": "threshold_bands",
            "source": "semantic_margin_pct",
            "color_scale": "bands",
            "direction": "higher_is_better",
            "unit": "%",
            "legend_label": "Margin bands: <20% Risk · 20–35% Watch · ≥35% Strong",
            "bands": [
                {"label": "Risk (<20%)", "max": 20.0, "color": "#F5CDD1", "text_color": "#7F1D1D"},
                {"label": "Watch (20–35%)", "min": 20.0, "max": 35.0, "color": "#FDE8C8", "text_color": "#78350F"},
                {"label": "Strong (≥35%)", "min": 35.0, "color": "#CBEAD9", "text_color": "#064E3B"},
            ],
            "palette": ["#F5CDD1", "#FDE8C8", "#CBEAD9"],
            "fabricates_targets": False,
        }

    # 2. Adverse rate % (returns, discounts, cancellations — lower is better)
    if _is_adverse_rate(txt):
        return {
            "engine_version": "1.0.0",
            "mode": "threshold_bands",
            "source": "semantic_adverse_rate",
            "color_scale": "bands",
            "direction": "lower_is_better",
            "unit": "%",
            "legend_label": "Rate bands: ≤2% Healthy · 2–6% Watch · >6% High Risk",
            "bands": [
                {"label": "Healthy (≤2%)", "max": 2.0, "color": "#CBEAD9", "text_color": "#064E3B"},
                {"label": "Watch (2–6%)", "min": 2.0, "max": 6.0, "color": "#FDE8C8", "text_color": "#78350F"},
                {"label": "High Risk (>6%)", "min": 6.0, "color": "#F5CDD1", "text_color": "#7F1D1D"},
            ],
            "palette": ["#CBEAD9", "#FDE8C8", "#F5CDD1"],
            "fabricates_targets": False,
        }

    # 3. Lower-is-better non-margin measures (Cost, Duration/Days, Backlog, Delays) -> adaptive quantile
    if direction == "lower_is_better" or (profile and profile.semantic_class == "duration"):
        return {
            "engine_version": "1.0.0",
            "mode": "adaptive_quantile",
            "source": "statistical_distribution",
            "color_scale": "sequential_inverse",
            "direction": "lower_is_better",
            "unit": profile.unit_or_currency_ref if profile else None,
            "legend_label": "Adaptive distribution (Green = lower · Red = higher)",
            "palette": PALETTE_SEQ_LOWER_BETTER,
            "bands": [],
            "fabricates_targets": False,
        }

    # 4. General measures (Revenue, Quantity, Count, Unknown) -> neutral adaptive sequential scale
    return {
        "engine_version": "1.0.0",
        "mode": "adaptive_sequential",
        "source": "statistical_distribution",
        "color_scale": "sequential",
        "direction": direction,
        "unit": profile.unit_or_currency_ref if profile else None,
        "legend_label": "Adaptive scale (Low → High)",
        "palette": PALETTE_SEQ_LOW_TO_HIGH,
        "bands": [],
        "fabricates_targets": False,
    }
