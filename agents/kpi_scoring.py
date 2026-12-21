"""
Deterministic KPI Scoring, Formula Validation, Calculation & Custom KPI Services.

Scoring Framework (strictly deterministic, 100 points total):
- Business relevance:                25%
- Data availability and quality:     20%
- Analytical value:                  20%
- Measure and dimension suitability: 15%
- Comparison feasibility:            10%
- Data reliability:                  10%
"""

from __future__ import annotations
import ast
import re
from typing import Any, Dict, List, Optional, Set
import uuid
from pydantic import BaseModel, Field

from agents.cds_understanding import DataUnderstandingReport
from agents.classifier import Additivity, ClassifiedModel
from agents.kpi_recommender import KpiRecommendation


ALLOWED_AGGREGATIONS = {"SUM", "AVG", "MIN", "MAX", "COUNT", "COUNT_DISTINCT", "RATIO", "PCT_CHANGE", "PP_CHANGE", "FORMULA"}
ALLOWED_TRENDS = {"higher_is_better", "lower_is_better", "neutral"}


class ScoreBreakdown(BaseModel):
    business_relevance: float            # / 25
    data_availability_quality: float     # / 20
    analytical_value: float              # / 20
    measure_dimension_suitability: float # / 15
    comparison_feasibility: float        # / 10
    data_reliability: float              # / 10


class ScoredKpiRecommendation(BaseModel):
    kpi: KpiRecommendation
    score: float
    confidence: float
    priority: str                        # High | Medium | Low
    score_breakdown: ScoreBreakdown
    explanation: str
    missing_dependencies: List[str] = Field(default_factory=list)
    calculation_feasibility: str = "feasible"  # feasible | partial | unavailable
    trend_direction: str = "higher_is_better"
    comparison_logic: str = "Period-over-period"
    decimal_precision: int = 2
    actual_value: Optional[float] = None
    actual_comparison_value: Optional[float] = None
    actual_variance_pct: Optional[float] = None
    lineage_basis: str = "actual_only"
    is_custom: bool = False
    is_edited: bool = False
    supporting_text: str = ""


class KpiValidationResult(BaseModel):
    is_valid: bool
    errors: List[str] = Field(default_factory=list)
    warnings: List[str] = Field(default_factory=list)
    referenced_measures: List[str] = Field(default_factory=list)
    compatible_units: bool = True
    calculated_actual_value: Optional[float] = None


class CustomKpiInput(BaseModel):
    kpi_id: Optional[str] = None
    kpi_name: str
    description: str = ""
    primary_measure: str
    secondary_measure: Optional[str] = None
    additional_measures: List[str] = Field(default_factory=list)
    aggregation: str = "SUM"
    formula: Optional[str] = None
    dimensions: List[str] = Field(default_factory=list)
    unit: Optional[str] = None
    currency_field: Optional[str] = None
    decimal_precision: int = 2
    comparison_logic: str = "Period-over-period"
    trend_direction: str = "higher_is_better"
    format_hint: str = "number"
    supporting_text: str = ""
    recommended_chart: str = "bar_column"


def _safe_eval_arithmetic(expr: str, env: Dict[str, float]) -> float:
    """Safely evaluate arithmetic expression over aggregated measure variables."""
    tree = ast.parse(expr, mode="eval")

    def _eval(node: ast.AST) -> float:
        if isinstance(node, ast.Expression):
            return _eval(node.body)
        if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)):
            return float(node.value)
        if isinstance(node, ast.Name):
            if node.id not in env:
                raise ValueError(f"Unknown measure identifier '{node.id}' in formula.")
            return float(env[node.id])
        if isinstance(node, ast.UnaryOp):
            val = _eval(node.operand)
            if isinstance(node.op, ast.USub):
                return -val
            if isinstance(node.op, ast.UAdd):
                return val
            raise ValueError("Unsupported unary operator.")
        if isinstance(node, ast.BinOp):
            left = _eval(node.left)
            right = _eval(node.right)
            if isinstance(node.op, ast.Add):
                return left + right
            if isinstance(node.op, ast.Sub):
                return left - right
            if isinstance(node.op, ast.Mult):
                return left * right
            if isinstance(node.op, ast.Div):
                if right == 0:
                    return 0.0
                return left / right
            raise ValueError("Unsupported binary operator.")
        raise ValueError(f"Unsupported syntax in formula: {type(node).__name__}")

    return _eval(tree)


class KPIDefinitionValidator:
    """Validates KPI formulas, measure/dimension bindings, and unit/currency compatibility."""

    @staticmethod
    def _extract_identifiers(formula: str) -> List[str]:
        tokens = re.findall(r"\b[A-Za-z_][A-Za-z0-9_]*\b", formula or "")
        reserved = {"SUM", "AVG", "MIN", "MAX", "COUNT", "COUNT_DISTINCT", "ABS", "ROUND"}
        return [t for t in tokens if t.upper() not in reserved]

    def _aggregate_measure(self, rows: List[Dict[str, Any]], field: str, agg: str) -> float:
        vals: List[float] = []
        raw_vals: List[Any] = []
        for r in rows:
            v = r.get(field)
            if v is not None and v != "":
                raw_vals.append(v)
                try:
                    vals.append(float(v))
                except (TypeError, ValueError):
                    pass
        agg_u = (agg or "SUM").upper()
        if agg_u == "COUNT":
            return float(len(raw_vals))
        if agg_u == "COUNT_DISTINCT":
            return float(len({str(x) for x in raw_vals}))
        if not vals:
            return 0.0
        if agg_u == "AVG":
            return sum(vals) / len(vals)
        if agg_u == "MIN":
            return min(vals)
        if agg_u == "MAX":
            return max(vals)
        return sum(vals)

    def calculate_on_records(
        self,
        records: List[Dict[str, Any]],
        primary_measure: str,
        aggregation: str = "SUM",
        formula: Optional[str] = None,
        secondary_measure: Optional[str] = None,
        additional_measures: Optional[List[str]] = None,
    ) -> Optional[float]:
        if not records:
            return None
        if not formula or not formula.strip():
            return round(self._aggregate_measure(records, primary_measure, aggregation), 4)

        expr = formula.strip()
        # Support AGG(Field) calls inside formula by pre-evaluating them into env variables
        agg_pattern = re.compile(r"\b(SUM|AVG|MIN|MAX|COUNT|COUNT_DISTINCT)\s*\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*\)", re.IGNORECASE)
        env: Dict[str, float] = {}

        def _replace_agg(match: re.Match) -> str:
            fn = match.group(1).upper()
            fld = match.group(2)
            var_name = f"__agg_{fn}_{fld}"
            env[var_name] = self._aggregate_measure(records, fld, fn)
            return var_name

        normalized_expr = agg_pattern.sub(_replace_agg, expr)
        # Any bare measure identifier uses the KPI's default aggregation
        for ident in self._extract_identifiers(normalized_expr):
            if ident not in env:
                env[ident] = self._aggregate_measure(records, ident, aggregation)

        if primary_measure and primary_measure not in env:
            env[primary_measure] = self._aggregate_measure(records, primary_measure, aggregation)
        if secondary_measure and secondary_measure not in env:
            env[secondary_measure] = self._aggregate_measure(records, secondary_measure, aggregation)
        for m in (additional_measures or []):
            if m and m not in env:
                env[m] = self._aggregate_measure(records, m, aggregation)

        val = _safe_eval_arithmetic(normalized_expr, env)
        return round(val, 4)

    def validate(
        self,
        kpi_input: CustomKpiInput,
        model: ClassifiedModel,
        actual_records: Optional[List[Dict[str, Any]]] = None,
    ) -> KpiValidationResult:
        errors: List[str] = []
        warnings: List[str] = []
        meas_map = {m.technical_name: m for m in model.measures if not m.is_hidden}
        all_field_map = {f.technical_name: f for f in model.fields if not f.is_hidden}

        if not kpi_input.kpi_name.strip():
            errors.append("KPI name is required.")

        if kpi_input.primary_measure not in all_field_map:
            errors.append(f"Primary measure '{kpi_input.primary_measure}' does not exist in CDS View '{model.model_id}'.")

        agg = (kpi_input.aggregation or "SUM").upper()
        if agg not in ALLOWED_AGGREGATIONS:
            errors.append(f"Unsupported aggregation '{agg}'. Allowed: {sorted(ALLOWED_AGGREGATIONS)}.")

        if kpi_input.secondary_measure and kpi_input.secondary_measure not in all_field_map:
            errors.append(f"Secondary measure '{kpi_input.secondary_measure}' does not exist in CDS View '{model.model_id}'.")

        for extra in kpi_input.additional_measures:
            if extra not in all_field_map:
                errors.append(f"Additional measure '{extra}' does not exist in CDS View '{model.model_id}'.")

        referenced = [kpi_input.primary_measure]
        if kpi_input.secondary_measure:
            referenced.append(kpi_input.secondary_measure)
        referenced.extend(kpi_input.additional_measures)

        if kpi_input.formula and kpi_input.formula.strip():
            idents = self._extract_identifiers(kpi_input.formula)
            for ident in idents:
                if ident not in all_field_map:
                    errors.append(f"Formula references unknown field '{ident}'.")
                elif ident not in referenced:
                    referenced.append(ident)
            try:
                test_env = {ident: 100.0 for ident in idents}
                agg_pattern = re.compile(r"\b(SUM|AVG|MIN|MAX|COUNT|COUNT_DISTINCT)\s*\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*\)", re.IGNORECASE)
                norm = agg_pattern.sub(lambda m: m.group(2), kpi_input.formula.strip())
                _safe_eval_arithmetic(norm, test_env)
            except Exception as exc:
                errors.append(f"Invalid formula syntax: {exc}")

        # Check unit / currency compatibility when combining multiple measures with +/-
        compatible_units = True
        if kpi_input.formula and any(op in kpi_input.formula for op in ("+", "-")) and len(referenced) >= 2:
            sem_types = {meas_map[r].semantic_type for r in referenced if r in meas_map}
            if len(sem_types) > 1:
                compatible_units = False
                warnings.append(
                    f"Formula adds/subtracts measures with differing semantic types ({', '.join(sorted(str(s) for s in sem_types))}). Verify unit/currency compatibility."
                )

        # Non-additive SUM guard
        if agg == "SUM" and kpi_input.primary_measure in meas_map:
            if meas_map[kpi_input.primary_measure].additivity == Additivity.NON_ADDITIVE:
                warnings.append(
                    f"'{kpi_input.primary_measure}' is non-additive; prefer AVG, COUNT_DISTINCT, or a numerator/denominator ratio."
                )

        calc_val = None
        if not errors and actual_records:
            try:
                calc_val = self.calculate_on_records(
                    actual_records,
                    primary_measure=kpi_input.primary_measure,
                    aggregation=agg,
                    formula=kpi_input.formula,
                    secondary_measure=kpi_input.secondary_measure,
                    additional_measures=kpi_input.additional_measures,
                )
            except Exception as exc:
                errors.append(f"Formula evaluation failed on actual records: {exc}")

        return KpiValidationResult(
            is_valid=len(errors) == 0,
            errors=errors,
            warnings=warnings,
            referenced_measures=referenced,
            compatible_units=compatible_units,
            calculated_actual_value=calc_val,
        )


class KPIRecommendationScorer:
    """
    Deterministic 100-point KPI recommendation scorer using the exact framework:
    - Business relevance (25%)
    - Data availability & quality (20%)
    - Analytical value (20%)
    - Measure & dimension suitability (15%)
    - Comparison feasibility (10%)
    - Data reliability (10%)
    """

    def __init__(self):
        self.validator = KPIDefinitionValidator()

    @staticmethod
    def _infer_trend_direction(kpi: KpiRecommendation) -> str:
        text = f"{kpi.kpi_name} {kpi.source_measure}".lower()
        if any(k in text for k in ("return", "cancel", "cost", "discount", "backlog", "open", "lead time", "cycle", "days", "credit memo")):
            return "lower_is_better"
        if any(k in text for k in ("tax",)):
            return "neutral"
        return "higher_is_better"

    def score_all(
        self,
        kpis: List[KpiRecommendation],
        model: ClassifiedModel,
        understanding: DataUnderstandingReport,
        actual_records: List[Dict[str, Any]],
    ) -> List[ScoredKpiRecommendation]:
        meas_map = {m.technical_name: m for m in model.measures}
        prof_map = {mp.technical_name: mp for mp in understanding.measure_profiles}
        dim_map = {dp.technical_name: dp for dp in understanding.dimension_profiles}
        n_records = max(1, len(actual_records))

        scored: List[ScoredKpiRecommendation] = []
        for kpi in kpis:
            src = meas_map.get(kpi.source_measure)
            prof = prof_map.get(kpi.source_measure)
            missing_deps: List[str] = []

            # 1. Business relevance (25%)
            rel = 17.0
            if src:
                if src.semantic_type in ("currency", "quantity"):
                    rel += 5.0
                elif src.semantic_type in ("ratio", "duration", "count"):
                    rel += 4.0
                if src.kpi_suitable:
                    rel += 3.0
            rel = min(25.0, rel)

            # 2. Data availability and quality (20%)
            if prof and prof.non_null_count > 0:
                completeness = prof.non_null_count / n_records
                avail = round(20.0 * completeness, 1)
            else:
                avail = 0.0
                missing_deps.append(f"No non-null data observed for {kpi.source_measure}")

            # 3. Analytical value (20%)
            analyt = 13.0
            if kpi.is_derived:
                analyt += 4.0
            if kpi.recommended_chart in ("bar_column", "line", "combination_column_line", "donut", "waterfall"):
                analyt += 3.0
            analyt = min(20.0, analyt)

            # 4. Measure & dimension suitability (15%)
            suit = 7.0
            if src and src.additivity != Additivity.NON_ADDITIVE or kpi.aggregation in ("AVG", "COUNT_DISTINCT", "FORMULA", "RATIO"):
                suit += 4.0
            suitable_dims = [d for d in kpi.suitable_dimensions if d in dim_map and dim_map[d].breakdown_suitable]
            suit += min(4.0, len(suitable_dims) * 1.5)
            suit = min(15.0, suit)

            # 5. Comparison feasibility (10%)
            comp_feas = 4.0
            if understanding.comparison_feasibility.get("period_over_period"):
                comp_feas += 4.0
            if understanding.comparison_feasibility.get("year_over_year") or understanding.comparison_feasibility.get("actual_vs_target"):
                comp_feas += 2.0
            comp_feas = min(10.0, comp_feas)

            # 6. Data reliability (10%)
            rel_score = 7.0
            if prof and prof.outlier_count == 0:
                rel_score += 2.0
            elif prof and prof.outlier_count <= 2:
                rel_score += 1.0
            if kpi.validation_status == "valid":
                rel_score += 1.0
            rel_score = min(10.0, rel_score)

            total = round(rel + avail + analyt + suit + comp_feas + rel_score, 1)
            priority = "High" if total >= 85 else ("Medium" if total >= 70 else "Low")
            confidence = round(min(0.99, total / 100.0), 2)

            actual_val = self.validator.calculate_on_records(
                actual_records,
                primary_measure=kpi.source_measure,
                aggregation=kpi.aggregation,
                formula=kpi.formula,
                secondary_measure=kpi.source_measures[1] if len(kpi.source_measures) > 1 else None,
            )

            # Period-over-period comparison on actual records if time dimension exists
            actual_comp = None
            actual_var_pct = None
            time_field = understanding.time_coverage.get("primary_time_field")
            periods = understanding.time_coverage.get("periods") or []
            if time_field and len(periods) >= 2 and actual_val is not None:
                latest_p = periods[-1]
                latest_rows = [r for r in actual_records if str(r.get(time_field)) == latest_p]
                if latest_rows:
                    latest_v = self.validator.calculate_on_records(
                        latest_rows,
                        primary_measure=kpi.source_measure,
                        aggregation=kpi.aggregation,
                        formula=kpi.formula,
                        secondary_measure=kpi.source_measures[1] if len(kpi.source_measures) > 1 else None,
                    )
                    # Compare latest period against per-period average across actual records
                    if kpi.aggregation in ("AVG", "FORMULA", "RATIO") or kpi.format_hint == "percent":
                        actual_comp = actual_val
                    else:
                        actual_comp = round(actual_val / len(periods), 4)
                    if latest_v is not None and actual_comp and actual_comp != 0:
                        actual_var_pct = round(((latest_v - actual_comp) / abs(actual_comp)) * 100.0, 2)

            scored.append(ScoredKpiRecommendation(
                kpi=kpi,
                score=total,
                confidence=confidence,
                priority=priority,
                score_breakdown=ScoreBreakdown(
                    business_relevance=round(rel, 1),
                    data_availability_quality=round(avail, 1),
                    analytical_value=round(analyt, 1),
                    measure_dimension_suitability=round(suit, 1),
                    comparison_feasibility=round(comp_feas, 1),
                    data_reliability=round(rel_score, 1),
                ),
                explanation=f"Deterministic score {total}/100 ({priority} priority): {kpi.reason_for_selection}",
                missing_dependencies=missing_deps,
                calculation_feasibility="feasible" if not missing_deps else "partial",
                trend_direction=self._infer_trend_direction(kpi),
                comparison_logic="Latest Period vs Period Avg (Actuals)" if understanding.comparison_feasibility.get("period_over_period") else "Baseline N/A",
                decimal_precision=1 if kpi.format_hint == "percent" else 2,
                actual_value=actual_val,
                actual_comparison_value=actual_comp,
                actual_variance_pct=actual_var_pct,
                lineage_basis="actual_only",
            ))

        scored.sort(key=lambda s: s.score, reverse=True)
        return scored


class CustomKPIService:
    """Builds and updates validated Custom KPIs & edited AI KPIs."""

    def __init__(self):
        self.validator = KPIDefinitionValidator()

    def build_scored_custom_kpi(
        self,
        payload: CustomKpiInput,
        model: ClassifiedModel,
        actual_records: List[Dict[str, Any]],
        is_edited: bool = False,
        is_custom: bool = True,
    ) -> tuple[ScoredKpiRecommendation, KpiValidationResult]:
        validation = self.validator.validate(payload, model, actual_records=actual_records)
        kpi_id = payload.kpi_id or f"custom_{uuid.uuid4().hex[:8]}"
        meas_map = {m.technical_name: m for m in model.measures}
        pm = meas_map.get(payload.primary_measure)

        sources = [payload.primary_measure]
        if payload.secondary_measure:
            sources.append(payload.secondary_measure)
        for am in payload.additional_measures:
            if am not in sources:
                sources.append(am)

        kpi_rec = KpiRecommendation(
            kpi_id=kpi_id,
            kpi_name=payload.kpi_name.strip(),
            source_measure=payload.primary_measure,
            source_measures=sources,
            business_explanation=payload.description or f"User-configured KPI over {payload.primary_measure}.",
            formula=payload.formula.strip() if payload.formula else None,
            is_derived=bool(payload.formula and payload.formula.strip()),
            aggregation=payload.aggregation.upper(),
            additivity=pm.additivity.value if pm and pm.additivity else "undetermined",
            unit=payload.unit or (pm.unit if pm else None),
            currency_field=payload.currency_field or (pm.currency_field if pm else None),
            unit_field=pm.unit_field if pm else None,
            format_hint=payload.format_hint or ("percent" if (payload.unit == "%" or payload.aggregation in ("RATIO", "PCT_CHANGE")) else "number"),
            suitable_dimensions=payload.dimensions or [d.technical_name for d in model.dimensions[:3]],
            recommended_chart=payload.recommended_chart or "bar_column",
            reason_for_selection=payload.supporting_text or "Configured in KPI Designer",
            validation_status="valid" if validation.is_valid else "rejected",
            validation_notes=validation.warnings,
        )

        scored = ScoredKpiRecommendation(
            kpi=kpi_rec,
            score=95.0 if validation.is_valid else 40.0,
            confidence=0.95 if validation.is_valid else 0.4,
            priority="High" if validation.is_valid else "Low",
            score_breakdown=ScoreBreakdown(
                business_relevance=24.0,
                data_availability_quality=20.0 if validation.calculated_actual_value is not None else 10.0,
                analytical_value=19.0,
                measure_dimension_suitability=14.0 if validation.compatible_units else 9.0,
                comparison_feasibility=9.0,
                data_reliability=9.0 if validation.is_valid else 4.0,
            ),
            explanation="Custom / edited KPI validated deterministically against CDS metadata and 20 actual records.",
            missing_dependencies=validation.errors,
            calculation_feasibility="feasible" if validation.is_valid else "unavailable",
            trend_direction=payload.trend_direction if payload.trend_direction in ALLOWED_TRENDS else "higher_is_better",
            comparison_logic=payload.comparison_logic,
            decimal_precision=payload.decimal_precision,
            actual_value=validation.calculated_actual_value,
            lineage_basis="actual_only",
            is_custom=is_custom,
            is_edited=is_edited,
            supporting_text=payload.supporting_text,
        )
        return scored, validation
