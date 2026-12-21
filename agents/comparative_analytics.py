"""
Comparative Analytics & Business-Direction Indicator Engine.

Implements mathematically accurate, business-context-aware comparisons:
  - Absolute variance = Actual - Baseline
  - Percentage variance = ((Actual - Baseline) / Baseline) * 100  (safe on zero/None)
  - Percentage-point variance = Current% - Baseline%  (never confused with % change)

Determines favorable / unfavorable / neutral / unavailable strictly from the
metric's business direction (e.g., higher cost or returns = unfavorable red;
lower return rate = favorable green). Never fabricates missing baselines/targets.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


COLOR_FAVORABLE = "#16865B"
COLOR_UNFAVORABLE = "#D14352"
COLOR_NEUTRAL = "#64748B"

_LOWER_IS_BETTER_KWS = (
    "cost", "expense", "return", "refund", "cancel", "discount",
    "delay", "overdue", "cycle", "lead time", "leadtime", "backlog", "defect", "loss",
)
_HIGHER_IS_BETTER_KWS = (
    "revenue", "netamount", "grossamount", "sales", "profit", "margin",
    "quantity", "billed", "retention", "attainment", "conversion", "value", "order",
)


class ComparisonResult(BaseModel):
    actual: Optional[float] = None
    baseline: Optional[float] = None
    absolute_variance: Optional[float] = None
    percentage_variance: Optional[float] = None
    percentage_point_variance: Optional[float] = None
    is_percentage: bool = False
    direction: str = "neutral"            # higher_is_better | lower_is_better | neutral
    status: str = "unavailable"           # favorable | unfavorable | neutral | unavailable
    color: Optional[str] = None
    formatted_variance: str = ""
    has_comparison: bool = False


class ComparativeHeatmapCell(BaseModel):
    row_key: str
    col_key: str
    actual: float
    baseline: Optional[float] = None
    variance_value: Optional[float] = None
    variance_label: str = ""
    status: str = "unavailable"
    color: Optional[str] = None
    is_percentage: bool = False


def infer_metric_direction(metric_name: str, description: str = "") -> str:
    txt = f"{metric_name} {description}".lower()
    if any(k in txt for k in _LOWER_IS_BETTER_KWS):
        return "lower_is_better"
    if any(k in txt for k in _HIGHER_IS_BETTER_KWS):
        return "higher_is_better"
    return "neutral"


def absolute_variance(actual: Optional[float], baseline: Optional[float]) -> Optional[float]:
    if actual is None or baseline is None:
        return None
    return round(float(actual) - float(baseline), 4)


def percentage_variance(actual: Optional[float], baseline: Optional[float]) -> Optional[float]:
    if actual is None or baseline is None or float(baseline) == 0.0:
        return None
    return round(((float(actual) - float(baseline)) / abs(float(baseline))) * 100.0, 2)


def percentage_point_variance(current_pct: Optional[float], baseline_pct: Optional[float]) -> Optional[float]:
    if current_pct is None or baseline_pct is None:
        return None
    return round(float(current_pct) - float(baseline_pct), 2)


def evaluate_comparison(
    metric_name: str,
    actual: Optional[float],
    baseline: Optional[float],
    *,
    is_percentage: bool = False,
    direction_override: Optional[str] = None,
    description: str = "",
    neutral_threshold: float = 0.05,
    currency_actual: Optional[str] = None,
    currency_baseline: Optional[str] = None,
) -> ComparisonResult:
    """
    Evaluates a comparison safely and semantically.
    Never fabricates a variance when baseline is None, zero (for % change),
    or when currencies differ.
    """
    direction = direction_override or infer_metric_direction(metric_name, description)
    if actual is None or baseline is None:
        return ComparisonResult(actual=actual, baseline=baseline, is_percentage=is_percentage, direction=direction)

    # Reject mixed currency comparison
    if currency_actual and currency_baseline and currency_actual != currency_baseline:
        return ComparisonResult(
            actual=actual, baseline=baseline, is_percentage=is_percentage,
            direction=direction, status="unavailable", color=None,
            formatted_variance="Currency mismatch", has_comparison=False,
        )

    abs_v = absolute_variance(actual, baseline)
    if is_percentage:
        pp_v = percentage_point_variance(actual, baseline)
        pct_v = None
        delta_for_status = pp_v
        fmt = f"{pp_v:+.1f} pp" if pp_v is not None else ""
    else:
        pp_v = None
        pct_v = percentage_variance(actual, baseline)
        delta_for_status = pct_v
        fmt = f"{pct_v:+.1f}%" if pct_v is not None else ""

    if delta_for_status is None:
        return ComparisonResult(
            actual=actual, baseline=baseline, absolute_variance=abs_v,
            percentage_variance=pct_v, percentage_point_variance=pp_v,
            is_percentage=is_percentage, direction=direction,
            status="unavailable", color=None, formatted_variance="", has_comparison=False,
        )

    if abs(delta_for_status) < neutral_threshold:
        status, color = "neutral", COLOR_NEUTRAL
    elif direction == "higher_is_better":
        status, color = ("favorable", COLOR_FAVORABLE) if delta_for_status > 0 else ("unfavorable", COLOR_UNFAVORABLE)
    elif direction == "lower_is_better":
        status, color = ("favorable", COLOR_FAVORABLE) if delta_for_status < 0 else ("unfavorable", COLOR_UNFAVORABLE)
    else:
        status, color = "neutral", COLOR_NEUTRAL

    return ComparisonResult(
        actual=actual,
        baseline=baseline,
        absolute_variance=abs_v,
        percentage_variance=pct_v,
        percentage_point_variance=pp_v,
        is_percentage=is_percentage,
        direction=direction,
        status=status,
        color=color,
        formatted_variance=fmt,
        has_comparison=True,
    )


def build_comparative_heatmap_cells(
    rows: List[Dict[str, Any]],
    row_dim: str,
    col_dim: str,
    measure: str,
    *,
    cost_measure: Optional[str] = None,
    period_dim: Optional[str] = None,
    current_period: Optional[str] = None,
    baseline_period: Optional[str] = None,
) -> List[ComparativeHeatmapCell]:
    """
    Computes comparative heatmap cells using aggregated base measures.
    When `cost_measure` is supplied, calculates Margin % = (SUM(rev)-SUM(cost))/SUM(rev)*100
    and expresses variance in percentage points (`pp`).
    Only computes variance when both current_period and baseline_period exist in rows.
    """
    def _agg(bucket: List[Dict[str, Any]]) -> Optional[float]:
        if not bucket:
            return None
        s_rev = sum(float(r.get(measure) or 0.0) for r in bucket)
        if cost_measure:
            if s_rev == 0.0:
                return None
            s_cost = sum(float(r.get(cost_measure) or 0.0) for r in bucket)
            return round(((s_rev - s_cost) / s_rev) * 100.0, 2)
        return round(s_rev, 2)

    is_pct = bool(cost_measure)
    metric_label = "Gross Margin %" if is_pct else measure
    row_keys = sorted({str(r.get(row_dim, "")) for r in rows if r.get(row_dim) is not None})
    col_keys = sorted({str(r.get(col_dim, "")) for r in rows if r.get(col_dim) is not None})
    has_periods = bool(period_dim and current_period and baseline_period)

    cells: List[ComparativeHeatmapCell] = []
    for rk in row_keys:
        for ck in col_keys:
            base_bucket = [r for r in rows if str(r.get(row_dim, "")) == rk and str(r.get(col_dim, "")) == ck]
            if not base_bucket:
                continue
            if has_periods:
                cur_b = [r for r in base_bucket if str(r.get(period_dim, "")) == str(current_period)]
                prev_b = [r for r in base_bucket if str(r.get(period_dim, "")) == str(baseline_period)]
                cur_val = _agg(cur_b)
                prev_val = _agg(prev_b)
            else:
                cur_val = _agg(base_bucket)
                prev_val = None

            if cur_val is None:
                continue
            cmp = evaluate_comparison(metric_label, cur_val, prev_val, is_percentage=is_pct)
            cells.append(ComparativeHeatmapCell(
                row_key=rk,
                col_key=ck,
                actual=cur_val,
                baseline=prev_val,
                variance_value=cmp.percentage_point_variance if is_pct else cmp.percentage_variance,
                variance_label=cmp.formatted_variance,
                status=cmp.status,
                color=cmp.color,
                is_percentage=is_pct,
            ))
    return cells
