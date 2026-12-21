"""
AI-Powered CDS Data Understanding Engine.

Reuses `agents/classifier.py` via `MeasureClassificationService` and
`DimensionAnalysisService`, and profiles actual + synthetic records to discover:
- Cardinality, missing values, uniqueness, numerical ranges & IQR outliers
- Time coverage & granularity
- Measure-to-measure & dimension-to-measure relationships
- Comparison feasibility & data quality score
- Dynamically discovered analytical business questions (zero hardcoded schemas)
"""

from __future__ import annotations
from collections import Counter
import math
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field

from adapters.base import ExtractedModelMetadata
from agents.classifier import (
    Additivity,
    ClassifiedField,
    ClassifiedModel,
    ClassifiedRole,
    DimensionCategory,
    classify_model,
)


class MeasureClassificationService:
    """Reusable service facade over metadata-driven measure classification."""

    def classify(self, extracted: ExtractedModelMetadata) -> List[ClassifiedField]:
        cm = classify_model(extracted)
        return cm.measures


class DimensionAnalysisService:
    """Reusable service facade over metadata-driven dimension analysis."""

    def analyze(self, extracted: ExtractedModelMetadata) -> List[ClassifiedField]:
        cm = classify_model(extracted)
        return cm.dimensions + cm.time_dimensions + cm.hierarchies


class MeasureProfile(BaseModel):
    technical_name: str
    label: str
    semantic_type: str
    additivity: str
    aggregation: Optional[str] = None
    non_null_count: int = 0
    missing_count: int = 0
    min_value: Optional[float] = None
    max_value: Optional[float] = None
    mean_value: Optional[float] = None
    median_value: Optional[float] = None
    std_dev: Optional[float] = None
    outlier_count: int = 0
    aggregation_suitable: bool = True


class DimensionProfile(BaseModel):
    technical_name: str
    label: str
    category: str
    cardinality: int = 0
    uniqueness_ratio: float = 0.0
    missing_count: int = 0
    top_values: List[Dict[str, Any]] = Field(default_factory=list)
    breakdown_suitable: bool = True


class DiscoveredRelationship(BaseModel):
    title: str
    measure: str
    dimension: str
    recommended_chart: str
    rationale: str


class DataUnderstandingReport(BaseModel):
    model_id: str
    records_analyzed: int
    lineage_scope: str = "actual_only"
    data_quality_score: float = 100.0
    time_coverage: Dict[str, Any] = Field(default_factory=dict)
    comparison_feasibility: Dict[str, Any] = Field(default_factory=dict)
    measure_profiles: List[MeasureProfile] = Field(default_factory=list)
    dimension_profiles: List[DimensionProfile] = Field(default_factory=list)
    discovered_relationships: List[DiscoveredRelationship] = Field(default_factory=list)
    analytical_insights: List[str] = Field(default_factory=list)


class CDSDataUnderstandingEngine:
    """Profiles CDS data & metadata to discover analytical structure dynamically."""

    def analyze(
        self,
        classified_model: ClassifiedModel,
        records: List[Dict[str, Any]],
        lineage_scope: str = "actual_only",
    ) -> DataUnderstandingReport:
        n = len(records)
        if n == 0:
            return DataUnderstandingReport(model_id=classified_model.model_id, records_analyzed=0, lineage_scope=lineage_scope)

        measure_profiles: List[MeasureProfile] = []
        dimension_profiles: List[DimensionProfile] = []
        total_cells = 0
        missing_cells = 0

        for m in classified_model.measures:
            if m.is_hidden:
                continue
            nums: List[float] = []
            miss = 0
            for r in records:
                total_cells += 1
                v = r.get(m.technical_name)
                if v is None or v == "":
                    miss += 1
                    missing_cells += 1
                    continue
                try:
                    nums.append(float(v))
                except (TypeError, ValueError):
                    miss += 1
                    missing_cells += 1

            min_v = min(nums) if nums else None
            max_v = max(nums) if nums else None
            mean_v = (sum(nums) / len(nums)) if nums else None
            med_v = None
            std_v = None
            outliers = 0
            if nums:
                s = sorted(nums)
                mid = len(s) // 2
                med_v = s[mid] if len(s) % 2 == 1 else (s[mid - 1] + s[mid]) / 2.0
                var = sum((x - mean_v) ** 2 for x in nums) / len(nums)
                std_v = math.sqrt(var)
                q1 = s[max(0, len(s) // 4)]
                q3 = s[min(len(s) - 1, (3 * len(s)) // 4)]
                iqr = q3 - q1
                if iqr > 0:
                    lo, hi = q1 - 1.5 * iqr, q3 + 1.5 * iqr
                    outliers = sum(1 for x in nums if x < lo or x > hi)

            measure_profiles.append(MeasureProfile(
                technical_name=m.technical_name,
                label=m.label,
                semantic_type=m.semantic_type or "numeric",
                additivity=m.additivity.value if m.additivity else "undetermined",
                aggregation=m.aggregation,
                non_null_count=len(nums),
                missing_count=miss,
                min_value=round(min_v, 2) if min_v is not None else None,
                max_value=round(max_v, 2) if max_v is not None else None,
                mean_value=round(mean_v, 2) if mean_v is not None else None,
                median_value=round(med_v, 2) if med_v is not None else None,
                std_dev=round(std_v, 2) if std_v is not None else None,
                outlier_count=outliers,
                aggregation_suitable=m.additivity != Additivity.NON_ADDITIVE,
            ))

        all_dims = classified_model.time_dimensions + classified_model.dimensions
        for d in all_dims:
            if d.is_hidden:
                continue
            vals = []
            miss = 0
            for r in records:
                total_cells += 1
                v = r.get(d.technical_name)
                if v is None or v == "":
                    miss += 1
                    missing_cells += 1
                else:
                    vals.append(str(v))
            counts = Counter(vals)
            card = len(counts)
            top = [{"value": k, "count": cnt} for k, cnt in counts.most_common(5)]
            cat = d.dimension_category.value if d.dimension_category else "other"
            suitable = (2 <= card <= 25) and cat not in ("document", "currency_unit")
            dimension_profiles.append(DimensionProfile(
                technical_name=d.technical_name,
                label=d.label,
                category=cat,
                cardinality=card,
                uniqueness_ratio=round(card / n, 3) if n > 0 else 0.0,
                missing_count=miss,
                top_values=top,
                breakdown_suitable=suitable,
            ))

        # Time coverage analysis
        time_coverage: Dict[str, Any] = {"has_time_dimension": bool(classified_model.time_dimensions), "periods": []}
        ym_dim = next(
            (d for d in classified_model.time_dimensions if "month" in d.technical_name.lower() or "yearmonth" in d.technical_name.lower()),
            classified_model.time_dimensions[0] if classified_model.time_dimensions else None,
        )
        if ym_dim:
            periods = sorted({str(r.get(ym_dim.technical_name)) for r in records if r.get(ym_dim.technical_name)})
            time_coverage = {
                "has_time_dimension": True,
                "primary_time_field": ym_dim.technical_name,
                "period_count": len(periods),
                "min_period": periods[0] if periods else None,
                "max_period": periods[-1] if periods else None,
                "periods": periods,
            }

        # Comparison feasibility (never invent PY/Target if single-year / no target)
        years = sorted({str(p)[:4] for p in time_coverage.get("periods", []) if len(str(p)) >= 4})
        has_target = any("target" in m.technical_name.lower() or "plan" in m.technical_name.lower() for m in classified_model.measures)
        comparison_feasibility = {
            "period_over_period": time_coverage.get("period_count", 0) >= 2,
            "year_over_year": len(years) >= 2,
            "actual_vs_target": has_target,
            "years_observed": years,
        }

        # Dynamically discover top analytical relationships
        primary_meas = next((m for m in classified_model.measures if m.kpi_suitable and m.additivity == Additivity.ADDITIVE), None)
        if not primary_meas and classified_model.measures:
            primary_meas = classified_model.measures[0]

        relationships: List[DiscoveredRelationship] = []
        if primary_meas:
            if ym_dim:
                relationships.append(DiscoveredRelationship(
                    title=f"{primary_meas.label} by {ym_dim.label}",
                    measure=primary_meas.technical_name,
                    dimension=ym_dim.technical_name,
                    recommended_chart="bar_column",
                    rationale="Tracks temporal progression and period-over-period variance across discovered time periods.",
                ))
            for dp in dimension_profiles:
                if not dp.breakdown_suitable or dp.category == "time":
                    continue
                chart = "donut" if dp.cardinality <= 4 else "bar_column"
                relationships.append(DiscoveredRelationship(
                    title=f"{primary_meas.label} by {dp.label}",
                    measure=primary_meas.technical_name,
                    dimension=dp.technical_name,
                    recommended_chart=chart,
                    rationale=f"Compares {primary_meas.label} across {dp.cardinality} distinct {dp.label} categories.",
                ))
                if len(relationships) >= 6:
                    break

        quality_score = round(100.0 * (1.0 - (missing_cells / max(1, total_cells))), 1)
        insights = [
            f"Discovered {len(measure_profiles)} measures and {len(dimension_profiles)} dimensions across {n} {lineage_scope.replace('_', ' ')} records.",
            f"Data completeness score: {quality_score}% ({missing_cells} missing cells out of {total_cells}).",
        ]
        if not comparison_feasibility["year_over_year"]:
            insights.append("Single-year data observed; YoY comparison requires multi-year history (using period-over-period instead).")
        if not comparison_feasibility["actual_vs_target"]:
            insights.append("No Target/Plan measure found in CDS View; Target Attainment widgets marked unavailable.")

        return DataUnderstandingReport(
            model_id=classified_model.model_id,
            records_analyzed=n,
            lineage_scope=lineage_scope,
            data_quality_score=quality_score,
            time_coverage=time_coverage,
            comparison_feasibility=comparison_feasibility,
            measure_profiles=measure_profiles,
            dimension_profiles=dimension_profiles,
            discovered_relationships=relationships,
            analytical_insights=insights,
        )
