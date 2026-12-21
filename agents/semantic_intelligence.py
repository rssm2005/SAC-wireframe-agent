"""
Phase 3 Semantic Intelligence Engine for SAP CDS Consumption Views.

Provides strictly metadata-driven semantic understanding WITHOUT sending any
actual business records to the LLM:
  1. Measure classification into semantic & additivity categories with valid
     aggregation rules (additive, semi_additive, non_additive, currency,
     quantity, percentage, ratio, price, duration, count, date_time, identifier).
  2. Valid derived KPI discovery & validation (only when required source
     fields and semantics actually exist in the CDS model).
  3. Strict currency & unit compatibility validation (never silently merges
     incompatible currencies/UoMs or blindly turns everything into dual-axis).
  4. Dimension-grain validation (cardinality, date granularity, semi-additive
     time warnings, and potential double-counting checks).
"""

from __future__ import annotations

import re
from typing import Any, Dict, List, Optional, Tuple
from pydantic import BaseModel, Field

from agents.classifier import (
    Additivity,
    ClassifiedField,
    ClassifiedModel,
    DimensionCategory,
)


class SemanticMeasureProfile(BaseModel):
    technical_name: str
    label: str
    semantic_class: str          # currency | quantity | percentage | ratio | price | duration | count | date_time | identifier | numeric
    additivity: str              # additive | semi_additive | non_additive | undetermined
    recommended_aggregation: str # SUM | AVG | WEIGHTED_AVG | COUNT_DISTINCT | RECALCULATE_FROM_BASE | LAST_NON_EMPTY
    unit_or_currency_ref: Optional[str] = None
    aggregation_rule: str
    warnings: List[str] = Field(default_factory=list)


class DerivedKPICandidate(BaseModel):
    kpi_key: str
    business_title: str
    formula: str
    source_measures: List[str]
    aggregation_sequence: str
    unit_or_currency: str
    required_metadata: List[str]
    validation_status: str = "valid"   # valid | unavailable
    reason: str = ""


class UnitCompatibilityResult(BaseModel):
    status: str                        # compatible | dual_axis_meaningful | incompatible_separate_charts | warning_mixed_ref
    message: str
    requires_separate_charts: bool = False
    allows_dual_axis: bool = False
    references: Dict[str, str] = Field(default_factory=dict)


class GrainValidationResult(BaseModel):
    is_valid: bool = True
    warnings: List[str] = Field(default_factory=list)
    grain_note: str = ""


def classify_measure_semantics(field: ClassifiedField) -> SemanticMeasureProfile:
    """
    Classifies a CDS measure using metadata, data type, aggregation annotation,
    unit/currency bindings, and semantic label cues (never field name alone).
    """
    txt = f"{field.technical_name} {field.label} {field.description or ''}".lower()
    st = (field.semantic_type or "").lower()
    agg = (field.aggregation or "").upper()
    dtype = (field.data_type or "").lower()
    add = field.additivity or Additivity.UNDETERMINED
    unit_ref = field.currency_field or field.unit_field or field.unit

    warnings: List[str] = []
    if dtype in ("date", "datetime", "timestamp"):
        return SemanticMeasureProfile(
            technical_name=field.technical_name, label=field.label,
            semantic_class="date_time", additivity="non_additive",
            recommended_aggregation="MIN/MAX", unit_or_currency_ref=None,
            aggregation_rule="Date/time field: never sum; use range, count, or duration difference.",
        )

    if field.is_key and not field.currency_field and not field.unit_field and st != "count":
        return SemanticMeasureProfile(
            technical_name=field.technical_name, label=field.label,
            semantic_class="identifier", additivity="non_additive",
            recommended_aggregation="COUNT_DISTINCT", unit_or_currency_ref=None,
            aggregation_rule="Identifier key: never sum; use COUNT_DISTINCT for entity counts.",
        )

    # Percentages & ratios
    if st in ("percent", "percentage") or "%" in txt or "percent" in txt or "pct" in txt or (field.unit or "").strip() == "%":
        return SemanticMeasureProfile(
            technical_name=field.technical_name, label=field.label,
            semantic_class="percentage", additivity=Additivity.NON_ADDITIVE.value,
            recommended_aggregation="RECALCULATE_FROM_BASE" if any(k in txt for k in ("margin", "rate", "attainment", "discount")) else "WEIGHTED_AVG",
            unit_or_currency_ref="%",
            aggregation_rule="Percentages are non-additive: never SUM. Recalculate from aggregated numerator/denominator or use weighted average.",
        )

    if st in ("ratio",) or add == Additivity.NON_ADDITIVE and any(k in txt for k in ("ratio", "index", "factor", "share")):
        return SemanticMeasureProfile(
            technical_name=field.technical_name, label=field.label,
            semantic_class="ratio", additivity=Additivity.NON_ADDITIVE.value,
            recommended_aggregation="RECALCULATE_FROM_BASE",
            unit_or_currency_ref=unit_ref,
            aggregation_rule="Ratios are non-additive: recalculate from aggregated base measures.",
        )

    # Prices
    if st in ("price", "unit_price") or any(k in txt for k in ("unit price", "selling price", "asp", "netprice", "priceperunit")):
        return SemanticMeasureProfile(
            technical_name=field.technical_name, label=field.label,
            semantic_class="price", additivity=Additivity.NON_ADDITIVE.value,
            recommended_aggregation="WEIGHTED_AVG",
            unit_or_currency_ref=unit_ref,
            aggregation_rule="Unit prices are non-additive: use weighted average (sum value / sum qty) or AVG.",
        )

    # Durations
    if st == "duration" or any(k in txt for k in ("days", "duration", "leadtime", "lead time", "cycle time")):
        return SemanticMeasureProfile(
            technical_name=field.technical_name, label=field.label,
            semantic_class="duration", additivity=Additivity.NON_ADDITIVE.value,
            recommended_aggregation="AVG",
            unit_or_currency_ref=unit_ref or "days",
            aggregation_rule="Durations are non-additive: use AVG or MEDIAN, never SUM across records.",
        )

    # Counts (use word boundaries so 'discount' or 'account' never trigger 'count'!)
    if st == "count" or agg in ("COUNT", "COUNT_DISTINCT") or (
        not field.currency_field and not field.unit_field and re.search(r"\b(count|number of)\b", txt)
    ):
        return SemanticMeasureProfile(
            technical_name=field.technical_name, label=field.label,
            semantic_class="count", additivity=Additivity.ADDITIVE.value,
            recommended_aggregation="COUNT_DISTINCT" if "distinct" in txt or "document" in txt or "order" in txt else "SUM",
            unit_or_currency_ref="count",
            aggregation_rule="Counts: use COUNT_DISTINCT for header/document entities to avoid item-grain double counting.",
        )

    # Semi-additive balances / backlog / inventory
    if add == Additivity.SEMI_ADDITIVE or any(k in txt for k in ("inventory", "stock", "balance", "backlog", "open order", "on hand")):
        warnings.append("Semi-additive balance: avoid summing across time periods; use latest snapshot or period average.")
        return SemanticMeasureProfile(
            technical_name=field.technical_name, label=field.label,
            semantic_class="currency" if field.currency_field else ("quantity" if field.unit_field else "numeric"),
            additivity=Additivity.SEMI_ADDITIVE.value,
            recommended_aggregation="LAST_NON_EMPTY",
            unit_or_currency_ref=unit_ref,
            aggregation_rule="Semi-additive measure: sum across org/product within one period, do NOT sum across time.",
            warnings=warnings,
        )

    # Additive currency
    if field.currency_field or st in ("amount", "currency"):
        return SemanticMeasureProfile(
            technical_name=field.technical_name, label=field.label,
            semantic_class="currency", additivity=Additivity.ADDITIVE.value,
            recommended_aggregation="SUM",
            unit_or_currency_ref=unit_ref or "currency",
            aggregation_rule="Currency amount: SUM only within consistent currency (convert explicitly before mixing).",
        )

    # Additive quantity
    if field.unit_field or st == "quantity":
        return SemanticMeasureProfile(
            technical_name=field.technical_name, label=field.label,
            semantic_class="quantity", additivity=Additivity.ADDITIVE.value,
            recommended_aggregation="SUM",
            unit_or_currency_ref=unit_ref or "uom",
            aggregation_rule="Quantity: SUM only within compatible Unit of Measure (UoM).",
        )

    return SemanticMeasureProfile(
        technical_name=field.technical_name, label=field.label,
        semantic_class="numeric", additivity=add.value,
        recommended_aggregation=agg or "SUM",
        unit_or_currency_ref=unit_ref,
        aggregation_rule="General numeric measure: verify unit compatibility before aggregating.",
    )


def discover_valid_derived_kpis(model: ClassifiedModel) -> List[DerivedKPICandidate]:
    """
    Discovers ONLY calculated KPIs whose required source measures exist in the
    CDS model. Never invents unsupported metrics or targets.
    """
    meas = [m for m in model.measures if not m.is_hidden]

    def _find(*kws: str) -> Optional[ClassifiedField]:
        for f in meas:
            t = f"{f.technical_name} {f.label}".lower()
            if any(k in t for k in kws):
                return f
        return None

    rev = _find("netamount", "netorder", "netrevenue", "productrevenue", "net billed", "net order")
    gross = _find("grossamount", "grossorder", "grossvalue", "gross billed")
    cost = _find("costamount", "cost amount", "cogs", "costofsales")
    disc = _find("discountamount", "discount amount", "discountvalue")
    qty = _find("quantity", "qty")
    ord_cnt = _find("ordercount", "documentcount", "salesordercount", "billingdocumentcount")
    ret = _find("returnamount", "returnvalue", "returns")
    cancel = _find("cancelled", "cancellation")
    target = _find("target", "plan", "quota")
    cycle = _find("fulfillmentdays", "cycledays", "leadtime", "duration")

    candidates: List[DerivedKPICandidate] = []

    if rev and cost:
        crcy = rev.currency_field or "currency"
        candidates.append(DerivedKPICandidate(
            kpi_key="gross_profit",
            business_title="Gross Profit",
            formula=f"SUM({rev.technical_name}) - SUM({cost.technical_name})",
            source_measures=[rev.technical_name, cost.technical_name],
            aggregation_sequence="Aggregate revenue and cost separately, then subtract.",
            unit_or_currency=crcy,
            required_metadata=[rev.technical_name, cost.technical_name],
        ))
        candidates.append(DerivedKPICandidate(
            kpi_key="gross_margin_pct",
            business_title="Gross Profit Margin %",
            formula=f"(SUM({rev.technical_name}) - SUM({cost.technical_name})) / SUM({rev.technical_name}) * 100",
            source_measures=[rev.technical_name, cost.technical_name],
            aggregation_sequence="Sum numerator & denominator across scope, then divide (never average row margins).",
            unit_or_currency="%",
            required_metadata=[rev.technical_name, cost.technical_name],
        ))

    if rev and qty:
        candidates.append(DerivedKPICandidate(
            kpi_key="average_selling_price",
            business_title="Average Selling Price",
            formula=f"SUM({rev.technical_name}) / SUM({qty.technical_name})",
            source_measures=[rev.technical_name, qty.technical_name],
            aggregation_sequence="Weighted average: sum revenue divided by sum quantity (within matching UoM & currency).",
            unit_or_currency=f"{rev.currency_field or 'currency'}/{qty.unit_field or qty.unit or 'unit'}",
            required_metadata=[rev.technical_name, qty.technical_name],
        ))

    if disc and gross:
        candidates.append(DerivedKPICandidate(
            kpi_key="discount_pct",
            business_title="Effective Discount %",
            formula=f"SUM({disc.technical_name}) / SUM({gross.technical_name}) * 100",
            source_measures=[disc.technical_name, gross.technical_name],
            aggregation_sequence="Weighted ratio: sum discount divided by sum gross value.",
            unit_or_currency="%",
            required_metadata=[disc.technical_name, gross.technical_name],
        ))

    if rev and ord_cnt:
        candidates.append(DerivedKPICandidate(
            kpi_key="average_order_value",
            business_title="Average Order / Document Value",
            formula=f"SUM({rev.technical_name}) / COUNT_DISTINCT({ord_cnt.technical_name})",
            source_measures=[rev.technical_name, ord_cnt.technical_name],
            aggregation_sequence="Sum net value divided by distinct order/document count.",
            unit_or_currency=rev.currency_field or "currency",
            required_metadata=[rev.technical_name, ord_cnt.technical_name],
        ))

    if rev and target:
        candidates.append(DerivedKPICandidate(
            kpi_key="target_attainment",
            business_title="Target Attainment %",
            formula=f"SUM({rev.technical_name}) / SUM({target.technical_name}) * 100",
            source_measures=[rev.technical_name, target.technical_name],
            aggregation_sequence="Sum actual divided by sum target (same currency & period).",
            unit_or_currency="%",
            required_metadata=[rev.technical_name, target.technical_name],
        ))

    if ret and rev:
        candidates.append(DerivedKPICandidate(
            kpi_key="return_rate",
            business_title="Return Rate %",
            formula=f"SUM({ret.technical_name}) / SUM({rev.technical_name}) * 100",
            source_measures=[ret.technical_name, rev.technical_name],
            aggregation_sequence="Sum returns divided by sum revenue.",
            unit_or_currency="%",
            required_metadata=[ret.technical_name, rev.technical_name],
        ))

    if cancel and ord_cnt:
        candidates.append(DerivedKPICandidate(
            kpi_key="cancellation_rate",
            business_title="Cancellation Rate %",
            formula=f"SUM({cancel.technical_name}) / SUM({ord_cnt.technical_name}) * 100",
            source_measures=[cancel.technical_name, ord_cnt.technical_name],
            aggregation_sequence="Sum cancelled count divided by total document count.",
            unit_or_currency="%",
            required_metadata=[cancel.technical_name, ord_cnt.technical_name],
        ))

    if cycle:
        candidates.append(DerivedKPICandidate(
            kpi_key="fulfillment_duration",
            business_title="Avg Fulfillment Duration",
            formula=f"AVG({cycle.technical_name})",
            source_measures=[cycle.technical_name],
            aggregation_sequence="Average duration across fulfilled items (never SUM).",
            unit_or_currency=cycle.unit or "days",
            required_metadata=[cycle.technical_name],
        ))

    return candidates


def check_unit_compatibility(
    measures: List[ClassifiedField],
    shared_dimension_count: int = 1,
    has_time_dimension: bool = False,
) -> UnitCompatibilityResult:
    """
    Strictly validates currency and unit compatibility across multi-measure visuals.
    Does NOT blindly recommend dual-axis for every incompatible pair — dual-axis
    is allowed only when a meaningful shared analytical dimension exists and the
    two measures represent a classic complementary pair (e.g. value+volume or
    duration+rate).
    """
    if len(measures) <= 1:
        ref = (measures[0].currency_field or measures[0].unit_field or measures[0].unit or measures[0].semantic_type) if measures else "numeric"
        return UnitCompatibilityResult(
            status="compatible",
            message=f"Single-measure view ({ref}); no axis unit conflict.",
            references={measures[0].technical_name: str(ref)} if measures else {},
        )

    profiles = [classify_measure_semantics(m) for m in measures]
    refs = {p.technical_name: str(p.unit_or_currency_ref or p.semantic_class) for p in profiles}
    classes = {p.semantic_class for p in profiles}
    unique_refs = set(refs.values())

    # Explicitly mixed currencies (e.g., USD vs INR, or TransactionCurrency vs CompanyCodeCurrency)
    if classes == {"currency"} and len(unique_refs) > 1:
        return UnitCompatibilityResult(
            status="incompatible_separate_charts",
            message=(
                f"Mixed currency references detected ({', '.join(f'{k}:{v}' for k, v in refs.items())}). "
                "Do NOT sum or share an axis across currencies without explicit conversion; separate charts recommended."
            ),
            requires_separate_charts=True,
            allows_dual_axis=False,
            references=refs,
        )

    # Explicitly mixed quantity UoMs (e.g., KG vs PC / WeightUnit vs VolumeUnit)
    if classes == {"quantity"} and len(unique_refs) > 1:
        return UnitCompatibilityResult(
            status="incompatible_separate_charts",
            message=(
                f"Incompatible quantity units detected ({', '.join(f'{k}:{v}' for k, v in refs.items())}). "
                "Do NOT combine different units of measure on one axis; separate charts recommended."
            ),
            requires_separate_charts=True,
            allows_dual_axis=False,
            references=refs,
        )

    # Different semantic classes (e.g., currency vs quantity, duration vs percentage, currency vs days)
    if len(classes) > 1:
        if "percentage" in classes and "currency" in classes and len(measures) == 2 and (has_time_dimension or shared_dimension_count >= 1):
            return UnitCompatibilityResult(
                status="dual_axis_meaningful",
                message=f"Dual-axis allowed (currency left, % right) over shared dimension: {', '.join(f'{k}:{v}' for k, v in refs.items())}.",
                allows_dual_axis=True,
                references=refs,
            )
        if {"currency", "quantity"} == classes and len(measures) == 2 and (has_time_dimension or shared_dimension_count >= 1):
            return UnitCompatibilityResult(
                status="dual_axis_meaningful",
                message=f"Dual-axis allowed (value left, volume right) over shared dimension: {', '.join(f'{k}:{v}' for k, v in refs.items())}.",
                allows_dual_axis=True,
                references=refs,
            )
        if {"duration", "percentage"} == classes and len(measures) == 2 and shared_dimension_count >= 1:
            return UnitCompatibilityResult(
                status="dual_axis_meaningful",
                message=f"Dual-axis allowed (duration left, rate % right) over shared dimension: {', '.join(f'{k}:{v}' for k, v in refs.items())}.",
                allows_dual_axis=True,
                references=refs,
            )
        return UnitCompatibilityResult(
            status="incompatible_separate_charts",
            message=(
                f"Incompatible measure units/classes ({', '.join(f'{k}:{v}' for k, v in refs.items())}). "
                "Avoid misleading dual-axis or shared-axis plots; use separate charts or a table."
            ),
            requires_separate_charts=True,
            allows_dual_axis=False,
            references=refs,
        )

    return UnitCompatibilityResult(
        status="compatible",
        message=f"Compatible units across all series ({', '.join(sorted(unique_refs))}).",
        references=refs,
    )


def validate_dimension_grain(
    measures: List[ClassifiedField],
    dimensions: List[ClassifiedField],
    aggregation: str,
    cardinality_map: Optional[Dict[str, int]] = None,
) -> GrainValidationResult:
    """
    Validates measure/dimension grain compatibility, semi-additive time rules,
    cardinality risks, and potential double counting.
    """
    warnings: List[str] = []
    cardinality_map = cardinality_map or {}
    has_time = any(d.dimension_category == DimensionCategory.TIME for d in dimensions)

    for m in measures:
        prof = classify_measure_semantics(m)
        if prof.additivity == Additivity.SEMI_ADDITIVE.value and has_time and aggregation.upper() == "SUM":
            warnings.append(
                f"Semi-additive measure '{m.technical_name}' should not use SUM across time periods; use snapshot/LAST_NON_EMPTY or AVG."
            )
        if prof.semantic_class == "count" and aggregation.upper() == "SUM" and any(
            d.dimension_category == DimensionCategory.DOCUMENT for d in dimensions
        ):
            warnings.append(
                f"Potential double counting: '{m.technical_name}' at document/item grain should use COUNT_DISTINCT."
            )

    for d in dimensions:
        card = cardinality_map.get(d.technical_name)
        if card and card > 25 and d.dimension_category not in (DimensionCategory.DOCUMENT, DimensionCategory.TIME):
            warnings.append(f"High cardinality dimension '{d.technical_name}' ({card} values): use Top-N ranking or table.")

    return GrainValidationResult(
        is_valid=len(warnings) == 0,
        warnings=warnings,
        grain_note=(
            f"Dimensions: {[d.technical_name for d in dimensions] or ['unaggregated']} | "
            f"Measures: {[m.technical_name for m in measures]} | Agg: {aggregation}"
        ),
    )


def build_semantic_context_for_llm(model: ClassifiedModel) -> Dict[str, Any]:
    """Compact metadata-only semantic summary injected into Gemini's prompt."""
    profiles = [classify_measure_semantics(m) for m in model.measures if not m.is_hidden]
    derived = discover_valid_derived_kpis(model)
    return {
        "model_id": model.model_id,
        "measure_semantics_catalog": [
            {
                "field": p.technical_name,
                "semantic_class": p.semantic_class,
                "additivity": p.additivity,
                "recommended_agg": p.recommended_aggregation,
                "unit_ref": p.unit_or_currency_ref,
                "rule": p.aggregation_rule,
            }
            for p in profiles
        ],
        "valid_derived_kpis": [
            {
                "key": d.kpi_key,
                "title": d.business_title,
                "formula": d.formula,
                "unit": d.unit_or_currency,
                "agg_sequence": d.aggregation_sequence,
            }
            for d in derived
        ],
        "has_time_dimensions": bool([d for d in model.time_dimensions if not d.is_hidden]),
    }
