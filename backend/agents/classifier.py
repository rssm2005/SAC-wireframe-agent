"""
Metadata-driven Automatic Classification Engine.

Independently classifies fields from ANY ExtractedModelMetadata into:
- Roles: measure, dimension, time, hierarchy
- Measure additivity: additive, semi_additive, non_additive, undetermined
- Measure semantic types: currency, quantity, ratio, duration, count, numeric
- Dimension business categories: time, geography, organization, product,
  partner, status, document, currency_unit, other
- KPI suitability: boolean flag, score, reason, and analytical caveats

Classification relies on metadata, data types, aggregation annotations,
unit/currency bindings, relationships, and semantic annotations — never on
hardcoded model schemas, KPI definitions, or field names alone.
"""

from __future__ import annotations
from enum import Enum
from typing import Any, Dict, List, Optional, Set
from pydantic import BaseModel, Field

from adapters.base import ExtractedModelMetadata, RawFieldMetadata, ModelRelationship


class ClassifiedRole(str, Enum):
    MEASURE = "measure"
    DIMENSION = "dimension"
    TIME = "time"
    HIERARCHY = "hierarchy"


class Additivity(str, Enum):
    ADDITIVE = "additive"
    SEMI_ADDITIVE = "semi_additive"
    NON_ADDITIVE = "non_additive"
    UNDETERMINED = "undetermined"


class DimensionCategory(str, Enum):
    TIME = "time"
    GEOGRAPHY = "geography"
    ORGANIZATION = "organization"
    PRODUCT = "product"
    PARTNER = "partner"
    STATUS = "status"
    DOCUMENT = "document"
    CURRENCY_UNIT = "currency_unit"
    OTHER = "other"


class ClassifiedField(BaseModel):
    """Fully classified field with auditable evidence signals."""
    technical_name: str
    label: str
    description: Optional[str] = None
    data_type: str
    edm_type: Optional[str] = None
    position: int = 0
    is_key: bool = False
    is_hidden: bool = False
    role: ClassifiedRole
    role_confidence: float = 0.0
    aggregation: Optional[str] = None
    additivity: Optional[Additivity] = None
    additivity_confidence: Optional[float] = None
    dimension_category: Optional[DimensionCategory] = None
    category_confidence: Optional[float] = None
    semantic_type: Optional[str] = None         # currency, quantity, ratio, duration, count, numeric, time, etc.
    unit: Optional[str] = None
    unit_field: Optional[str] = None
    currency_field: Optional[str] = None
    source_relationship: Optional[str] = None
    annotations: Dict[str, Any] = Field(default_factory=dict)
    kpi_suitable: bool = False
    kpi_suitability_score: float = 0.0
    kpi_suitability_reason: str = ""
    kpi_caveats: List[str] = Field(default_factory=list)
    evidence: List[str] = Field(default_factory=list)


class ClassificationSummary(BaseModel):
    total_fields: int
    measure_count: int
    kpi_suitable_measure_count: int
    hidden_measure_count: int
    dimension_count: int
    time_dimension_count: int
    hierarchy_count: int
    additivity_breakdown: Dict[str, int] = Field(default_factory=dict)
    dimension_category_breakdown: Dict[str, int] = Field(default_factory=dict)
    has_time: bool = False
    has_geography: bool = False
    has_organization: bool = False
    has_product: bool = False
    has_relationships: bool = False


class ClassifiedModel(BaseModel):
    model_id: str
    space_id: str
    display_name: str
    description: Optional[str] = None
    source_type: str
    is_sample: bool = True
    entity_name: str
    fields: List[ClassifiedField] = Field(default_factory=list)
    measures: List[ClassifiedField] = Field(default_factory=list)
    kpi_suitable_measures: List[ClassifiedField] = Field(default_factory=list)
    dimensions: List[ClassifiedField] = Field(default_factory=list)
    time_dimensions: List[ClassifiedField] = Field(default_factory=list)
    relationships: List[ModelRelationship] = Field(default_factory=list)
    summary: ClassificationSummary
    classification_notes: List[str] = Field(default_factory=list)


NUMERIC_TYPES = {"decimal", "integer", "double", "float", "single", "int16", "int32", "int64"}
TIME_TYPES = {"date", "datetime", "time", "timestamp"}

TIME_ANNOTATION_PREFIXES = (
    "Common.IsCalendar",
    "Common.IsFiscal",
    "Analytics.time",
)
TIME_SAP_SEMANTICS = {
    "date", "time", "datetime", "year", "yearmonth", "yearquarter",
    "yearweek", "month", "quarter", "fiscalyear", "fiscalperiod",
    "fiscalyearperiod", "calendar-date", "calendar-year-month",
}
GEO_ANNOTATION_PREFIXES = ("Semantics.address.", "Semantics.location.", "Analytics.geo")
GEO_SEMANTIC_OBJECTS = {
    "country", "region", "city", "location", "territory", "plantlocation",
    "postalcode", "state", "address", "market",
}
ORG_SEMANTIC_OBJECTS = {
    "salesorganization", "companycode", "distributionchannel", "division",
    "costcenter", "profitcenter", "controllingarea", "purchasingorganization",
    "purchasinggroup", "plant", "businessarea", "department", "organization",
}
PRODUCT_SEMANTIC_OBJECTS = {
    "product", "productgroup", "productcategory", "material", "materialgroup",
    "service", "sku", "producthierarchy", "article",
}
PARTNER_SEMANTIC_OBJECTS = {
    "customer", "customersegment", "soldtoparty", "shiptoparty", "supplier",
    "vendor", "businesspartner", "account", "employee", "salesrep", "contact",
}
DOC_SEMANTIC_OBJECTS = {
    "salesorder", "purchaseorder", "billingdocument", "invoice", "delivery",
    "accountingdocument", "contract", "quotation", "order",
}
RATIO_UNITS = {"%", "PCT", "PERCENT", "RATIO", "BPS"}
DURATION_UNITS = {"DAY", "DAYS", "HR", "HRS", "HOUR", "HOURS", "MIN", "SEC", "WEEK", "MONTH"}
NON_ADDITIVE_AGGS = {"AVG", "FORMULA", "COUNT_DISTINCT"}
SEMI_ADDITIVE_AGGS = {"LAST", "FIRST", "MIN", "MAX"}
ADDITIVE_AGGS = {"SUM", "COUNT"}


def _has_time_annotation(anns: Dict[str, Any]) -> Optional[str]:
    for key, val in anns.items():
        if val is False:
            continue
        for prefix in TIME_ANNOTATION_PREFIXES:
            if key.startswith(prefix):
                return f"{key}={val}"
        if key == "sap:semantics" and str(val).strip().lower() in TIME_SAP_SEMANTICS:
            return f"sap:semantics={val}"
        if key == "semanticType" and str(val).strip().lower() == "time":
            return f"semanticType={val}"
    return None


def _has_geo_annotation(anns: Dict[str, Any]) -> Optional[str]:
    for key, val in anns.items():
        if val is False:
            continue
        for prefix in GEO_ANNOTATION_PREFIXES:
            if key.startswith(prefix):
                return f"{key}={val}"
    return None


def _classify_role(
    field: RawFieldMetadata,
    currency_unit_refs: Set[str],
) -> tuple[ClassifiedRole, float, List[str]]:
    anns = field.annotations or {}
    evidence: List[str] = []
    dt = (field.data_type or "string").lower()
    agg = (field.aggregation or "").upper()
    sap_agg_role = str(anns.get("sap:aggregation-role", "")).strip().lower()

    # 1. Explicit hierarchy annotation
    if anns.get("sap:hierarchy-node-for") or anns.get("Hierarchy.parent") or anns.get("hierarchy") is True:
        evidence.append("Hierarchy annotation detected")
        return ClassifiedRole.HIERARCHY, 0.96, evidence

    # 2. Explicit measure annotation
    if anns.get("Analytics.Measure") is True:
        evidence.append("Annotation Analytics.Measure=true")
        if sap_agg_role == "measure":
            evidence.append("Attribute sap:aggregation-role=measure")
        if agg:
            evidence.append(f"Aggregation.default={agg}")
        evidence.append(f"dataType={dt}")
        return ClassifiedRole.MEASURE, 0.98, evidence

    if sap_agg_role == "measure":
        evidence.append("Attribute sap:aggregation-role=measure")
        if agg:
            evidence.append(f"Aggregation.default={agg}")
        evidence.append(f"dataType={dt}")
        return ClassifiedRole.MEASURE, 0.94, evidence

    # 3. Currency/unit descriptor fields (referenced by Measures.ISOCurrency / Measures.Unit or explicitly annotated)
    if (
        anns.get("Common.IsCurrency") is True
        or anns.get("Common.IsUnit") is True
        or str(anns.get("sap:semantics", "")).lower() in ("currency-code", "unit-of-measure")
        or field.technical_name in currency_unit_refs
    ):
        evidence.append("Currency/Unit descriptor role from annotation or measure reference")
        return ClassifiedRole.DIMENSION, 0.97, evidence

    # 4. Explicit dimension annotation (upgrade to TIME if time annotations or temporal data type exist)
    if anns.get("Analytics.Dimension") is True or sap_agg_role == "dimension":
        if anns.get("Analytics.Dimension") is True:
            evidence.append("Annotation Analytics.Dimension=true")
        if sap_agg_role == "dimension":
            evidence.append("Attribute sap:aggregation-role=dimension")
        if dt in TIME_TYPES:
            evidence.append(f"Temporal dataType={dt}")
            return ClassifiedRole.TIME, 0.98, evidence
        time_sig = _has_time_annotation(anns)
        if time_sig:
            evidence.append(f"Time annotation {time_sig}")
            return ClassifiedRole.TIME, 0.96, evidence
        if dt in NUMERIC_TYPES and agg == "NONE":
            evidence.append(f"Numeric attribute (dataType={dt}) excluded from measures via Aggregation.default=NONE")
        return ClassifiedRole.DIMENSION, 0.95, evidence

    # 5. Annotation-free fallback using data types + aggregation + keys + bindings
    if dt in TIME_TYPES:
        evidence.append(f"Temporal dataType={dt}")
        return ClassifiedRole.TIME, 0.92, evidence
    time_sig = _has_time_annotation(anns)
    if time_sig:
        evidence.append(f"Time annotation {time_sig}")
        return ClassifiedRole.TIME, 0.90, evidence

    if dt in NUMERIC_TYPES:
        if agg in (ADDITIVE_AGGS | SEMI_ADDITIVE_AGGS | NON_ADDITIVE_AGGS):
            evidence.append(f"Numeric dataType={dt} with Aggregation.default={agg}")
            return ClassifiedRole.MEASURE, 0.90, evidence
        if field.currency_field or field.unit_field or field.unit:
            evidence.append(f"Numeric dataType={dt} bound to unit/currency metadata")
            return ClassifiedRole.MEASURE, 0.88, evidence
        if field.is_key or agg == "NONE" or field.aggregatable is False:
            evidence.append(f"Numeric dataType={dt} treated as dimension (key={field.is_key}, agg={agg or 'none'})")
            return ClassifiedRole.DIMENSION, 0.82, evidence
        evidence.append(f"Numeric dataType={dt} without explicit role annotation (assumed measure)")
        return ClassifiedRole.MEASURE, 0.60, evidence

    evidence.append(f"Non-numeric dataType={dt} classified as dimension")
    return ClassifiedRole.DIMENSION, 0.85, evidence


def _classify_additivity(field: RawFieldMetadata) -> tuple[Additivity, float, List[str]]:
    anns = field.annotations or {}
    agg = (field.aggregation or "").upper()
    unit_upper = (field.unit or "").upper()
    behavior = str(anns.get("AnalyticsDetails.measureBehavior", "")).upper()
    is_calc = anns.get("AnalyticsDetails.calculatedMeasure") is True
    evidence: List[str] = []

    if is_calc:
        evidence.append("AnalyticsDetails.calculatedMeasure=true -> non-additive")
        return Additivity.NON_ADDITIVE, 0.96, evidence

    if agg in NON_ADDITIVE_AGGS:
        evidence.append(f"Aggregation.default={agg} -> non-additive")
        if unit_upper in RATIO_UNITS:
            evidence.append(f"Unit '{field.unit}' indicates ratio/percentage")
        return Additivity.NON_ADDITIVE, 0.95, evidence

    if unit_upper in RATIO_UNITS:
        evidence.append(f"Unit '{field.unit}' indicates percentage/ratio -> non-additive")
        return Additivity.NON_ADDITIVE, 0.92, evidence

    if behavior in ("SNAPSHOT", "BALANCE", "STOCK", "OPENING", "CLOSING", "INVENTORY"):
        evidence.append(f"AnalyticsDetails.measureBehavior={behavior} -> semi-additive")
        if agg in SEMI_ADDITIVE_AGGS:
            evidence.append(f"Aggregation.default={agg} confirms non-summable over time")
        return Additivity.SEMI_ADDITIVE, 0.96, evidence

    if agg in SEMI_ADDITIVE_AGGS:
        evidence.append(f"Aggregation.default={agg} -> semi-additive (cannot sum across time)")
        return Additivity.SEMI_ADDITIVE, 0.88, evidence

    if agg in ADDITIVE_AGGS:
        evidence.append(f"Aggregation.default={agg} -> additive across all dimensions")
        if field.currency_field:
            evidence.append(f"Bound to currency field '{field.currency_field}'")
        elif field.unit_field:
            evidence.append(f"Bound to unit field '{field.unit_field}'")
        return Additivity.ADDITIVE, 0.93, evidence

    # Low-confidence secondary check from description metadata if aggregation annotation is absent
    desc_lower = (field.description or "").lower()
    if any(tok in desc_lower for tok in ("percentage", "ratio", "average", "distinct count", "calculated")):
        evidence.append("Description metadata indicates ratio/average/distinct metric -> non-additive (inferred)")
        return Additivity.NON_ADDITIVE, 0.65, evidence
    if any(tok in desc_lower for tok in ("snapshot", "balance", "period-end", "as of")):
        evidence.append("Description metadata indicates snapshot/balance metric -> semi-additive (inferred)")
        return Additivity.SEMI_ADDITIVE, 0.65, evidence

    evidence.append("Insufficient aggregation metadata to determine additivity")
    return Additivity.UNDETERMINED, 0.35, evidence


def _classify_measure_semantic_type(field: RawFieldMetadata) -> tuple[str, List[str]]:
    anns = field.annotations or {}
    unit_upper = (field.unit or "").upper()
    sap_sem = str(anns.get("sap:semantics", "")).lower()
    agg = (field.aggregation or "").upper()
    evidence: List[str] = []

    if field.currency_field or sap_sem == "amount":
        evidence.append(
            f"Currency semantic from {'Measures.ISOCurrency=' + field.currency_field if field.currency_field else 'sap:semantics=amount'}"
        )
        return "currency", evidence
    if unit_upper in RATIO_UNITS or anns.get("AnalyticsDetails.calculatedMeasure") is True:
        evidence.append(f"Ratio semantic from unit/calculated annotation ({field.unit or 'calculated'})")
        return "ratio", evidence
    if unit_upper in DURATION_UNITS:
        evidence.append(f"Duration semantic from unit '{field.unit}'")
        return "duration", evidence
    if field.unit_field or sap_sem == "quantity":
        evidence.append(
            f"Quantity semantic from {'Measures.Unit=' + field.unit_field if field.unit_field else 'sap:semantics=quantity'}"
        )
        return "quantity", evidence
    if agg in ("COUNT", "COUNT_DISTINCT"):
        evidence.append(f"Count semantic from Aggregation.default={agg}")
        return "count", evidence
    return "numeric", []


def _classify_dimension_category(
    field: RawFieldMetadata,
    role: ClassifiedRole,
    currency_unit_refs: Set[str],
) -> tuple[DimensionCategory, float, List[str]]:
    anns = field.annotations or {}
    sem_obj = (field.semantic_object or "").strip().lower()
    rel_target = (field.source_relationship or "").strip().lower()
    desc_lower = (field.description or "").lower()
    evidence: List[str] = []

    # 1. Time
    if role == ClassifiedRole.TIME:
        return DimensionCategory.TIME, 0.97, ["Time role derived from temporal type/annotation"]

    # 2. Currency / Unit descriptor
    if (
        anns.get("Common.IsCurrency") is True
        or anns.get("Common.IsUnit") is True
        or str(anns.get("sap:semantics", "")).lower() in ("currency-code", "unit-of-measure")
        or field.technical_name in currency_unit_refs
    ):
        evidence.append("Annotated as currency/unit descriptor or referenced by a measure")
        return DimensionCategory.CURRENCY_UNIT, 0.97, evidence

    # 3. Geography via address/location annotations or SemanticObject or relationship
    geo_sig = _has_geo_annotation(anns)
    if geo_sig:
        evidence.append(f"Geography annotation {geo_sig}")
        return DimensionCategory.GEOGRAPHY, 0.96, evidence
    if sem_obj in GEO_SEMANTIC_OBJECTS:
        evidence.append(f"Common.SemanticObject={field.semantic_object} -> geography")
        return DimensionCategory.GEOGRAPHY, 0.93, evidence
    if any(k in rel_target for k in ("country", "region", "geo", "location")):
        evidence.append(f"Relationship target '{field.source_relationship}' -> geography")
        return DimensionCategory.GEOGRAPHY, 0.88, evidence

    # 4. Organization
    if sem_obj in ORG_SEMANTIC_OBJECTS:
        evidence.append(f"Common.SemanticObject={field.semantic_object} -> organization")
        return DimensionCategory.ORGANIZATION, 0.93, evidence
    if any(k in rel_target for k in ("org", "company", "plant", "costcenter", "profitcenter")):
        evidence.append(f"Relationship target '{field.source_relationship}' -> organization")
        return DimensionCategory.ORGANIZATION, 0.87, evidence

    # 5. Product
    if sem_obj in PRODUCT_SEMANTIC_OBJECTS:
        evidence.append(f"Common.SemanticObject={field.semantic_object} -> product")
        return DimensionCategory.PRODUCT, 0.93, evidence
    if any(k in rel_target for k in ("product", "material", "sku", "service")):
        evidence.append(f"Relationship target '{field.source_relationship}' -> product")
        return DimensionCategory.PRODUCT, 0.88, evidence

    # 6. Partner (Customer / Supplier / Employee)
    if sem_obj in PARTNER_SEMANTIC_OBJECTS:
        evidence.append(f"Common.SemanticObject={field.semantic_object} -> partner")
        return DimensionCategory.PARTNER, 0.93, evidence
    if any(k in rel_target for k in ("customer", "supplier", "vendor", "partner", "employee")):
        evidence.append(f"Relationship target '{field.source_relationship}' -> partner")
        return DimensionCategory.PARTNER, 0.88, evidence

    # 7. Document identifiers / keys
    if sem_obj in DOC_SEMANTIC_OBJECTS or field.is_key:
        if sem_obj in DOC_SEMANTIC_OBJECTS:
            evidence.append(f"Common.SemanticObject={field.semantic_object} -> document")
        if field.is_key:
            evidence.append("Marked as EntityType Key property")
        return DimensionCategory.DOCUMENT, 0.90, evidence

    # 8. Fixed-value status/lifecycle indicator
    if anns.get("Common.ValueListWithFixedValues") is True or "lifecycle status" in desc_lower or "status (" in desc_lower:
        evidence.append("Fixed-value / lifecycle status annotation detected")
        return DimensionCategory.STATUS, 0.86, evidence

    # 9. Weak descriptive metadata tie-breaker (clearly marked lower confidence)
    if any(tok in desc_lower for tok in ("country", "region", "territory", "ship-to market", "city")):
        evidence.append("Description metadata suggests geography (weak signal)")
        return DimensionCategory.GEOGRAPHY, 0.65, evidence
    if any(tok in desc_lower for tok in ("organizational unit", "legal accounting entity", "channel through which")):
        evidence.append("Description metadata suggests organization (weak signal)")
        return DimensionCategory.ORGANIZATION, 0.65, evidence
    if any(tok in desc_lower for tok in ("product line", "material or sku")):
        evidence.append("Description metadata suggests product (weak signal)")
        return DimensionCategory.PRODUCT, 0.65, evidence
    if any(tok in desc_lower for tok in ("business partner", "customer account", "supplier", "vendor")):
        evidence.append("Description metadata suggests partner (weak signal)")
        return DimensionCategory.PARTNER, 0.65, evidence

    return DimensionCategory.OTHER, 0.50, ["No domain-specific semantic annotation matched"]


def _evaluate_kpi_suitability(
    field: RawFieldMetadata,
    role: ClassifiedRole,
    additivity: Optional[Additivity],
    semantic_type: Optional[str],
) -> tuple[bool, float, str, List[str]]:
    caveats: List[str] = []

    if role != ClassifiedRole.MEASURE:
        return False, 0.0, "Non-measure field (dimension/attribute/time).", caveats

    if field.is_hidden:
        return False, 0.0, "Hidden internal helper measure excluded from KPI candidates.", caveats

    if field.aggregatable is False or (field.aggregation or "").upper() == "NONE":
        return False, 0.1, "Measure marked non-aggregatable; unsuitable for KPI rollup.", caveats

    score = 0.72
    reason_parts: List[str] = []

    if semantic_type == "currency":
        score += 0.18
        reason_parts.append("monetary measure suitable for executive value tracking")
    elif semantic_type == "ratio":
        score += 0.15
        reason_parts.append("rate/ratio measure suitable for efficiency and margin tracking")
    elif semantic_type == "quantity":
        score += 0.13
        reason_parts.append("volume/quantity measure suitable for throughput tracking")
    elif semantic_type == "duration":
        score += 0.12
        reason_parts.append("duration measure suitable for SLA and cycle-time monitoring")
    elif semantic_type == "count":
        score += 0.10
        reason_parts.append("count measure suitable for transaction volume monitoring")
    else:
        reason_parts.append("aggregatable numeric measure")

    if additivity == Additivity.ADDITIVE:
        score += 0.08
        reason_parts.append("fully additive across dimensions")
    elif additivity == Additivity.SEMI_ADDITIVE:
        score += 0.04
        reason_parts.append("semi-additive snapshot metric")
        caveats.append("Do not sum across time; use latest period snapshot value.")
    elif additivity == Additivity.NON_ADDITIVE:
        score += 0.02
        reason_parts.append("non-additive metric")
        caveats.append("Do not sum across slices; recompute formula, average, or distinct count at query grain.")
    else:
        score -= 0.08
        caveats.append("Additivity undetermined from metadata; verify aggregation behavior before publishing.")

    if field.currency_field:
        caveats.append(f"Dependent on currency field '{field.currency_field}'; filter to a single currency or apply FX conversion.")
    elif field.unit_field:
        caveats.append(f"Dependent on unit field '{field.unit_field}'; ensure homogeneous units before summing.")

    score = max(0.0, min(0.99, round(score, 2)))
    return True, score, "; ".join(reason_parts).capitalize() + ".", caveats


def classify_model(extracted: ExtractedModelMetadata) -> ClassifiedModel:
    """
    Run full metadata-driven classification on an ExtractedModelMetadata object.
    """
    # Identify fields referenced as currency or unit codes by any measure
    currency_unit_refs: Set[str] = set()
    for f in extracted.fields:
        if f.currency_field:
            currency_unit_refs.add(f.currency_field)
        if f.unit_field:
            currency_unit_refs.add(f.unit_field)

    classified_fields: List[ClassifiedField] = []
    notes: List[str] = []

    for field in extracted.fields:
        role, role_conf, role_ev = _classify_role(field, currency_unit_refs)
        evidence = list(role_ev)

        additivity: Optional[Additivity] = None
        add_conf: Optional[float] = None
        dim_cat: Optional[DimensionCategory] = None
        cat_conf: Optional[float] = None
        semantic_type: Optional[str] = None

        if role == ClassifiedRole.MEASURE:
            additivity, add_conf, add_ev = _classify_additivity(field)
            semantic_type, sem_ev = _classify_measure_semantic_type(field)
            evidence.extend(add_ev)
            evidence.extend(sem_ev)
        else:
            dim_cat, cat_conf, cat_ev = _classify_dimension_category(field, role, currency_unit_refs)
            semantic_type = dim_cat.value
            evidence.extend(cat_ev)

        kpi_suitable, kpi_score, kpi_reason, kpi_caveats = _evaluate_kpi_suitability(
            field, role, additivity, semantic_type
        )

        classified_fields.append(ClassifiedField(
            technical_name=field.technical_name,
            label=field.label,
            description=field.description,
            data_type=field.data_type,
            edm_type=field.edm_type,
            position=field.position,
            is_key=field.is_key,
            is_hidden=field.is_hidden,
            role=role,
            role_confidence=round(role_conf, 2),
            aggregation=field.aggregation,
            additivity=additivity,
            additivity_confidence=round(add_conf, 2) if add_conf is not None else None,
            dimension_category=dim_cat,
            category_confidence=round(cat_conf, 2) if cat_conf is not None else None,
            semantic_type=semantic_type,
            unit=field.unit,
            unit_field=field.unit_field,
            currency_field=field.currency_field,
            source_relationship=field.source_relationship,
            annotations=field.annotations,
            kpi_suitable=kpi_suitable,
            kpi_suitability_score=kpi_score,
            kpi_suitability_reason=kpi_reason,
            kpi_caveats=kpi_caveats,
            evidence=evidence,
        ))

    measures = [f for f in classified_fields if f.role == ClassifiedRole.MEASURE]
    kpi_measures = sorted(
        [f for f in measures if f.kpi_suitable],
        key=lambda x: x.kpi_suitability_score,
        reverse=True,
    )
    hidden_measures = [f for f in measures if f.is_hidden]
    dimensions = [f for f in classified_fields if f.role in (ClassifiedRole.DIMENSION, ClassifiedRole.TIME, ClassifiedRole.HIERARCHY)]
    time_dims = [f for f in classified_fields if f.role == ClassifiedRole.TIME]
    hierarchies = [f for f in classified_fields if f.role == ClassifiedRole.HIERARCHY]

    add_breakdown: Dict[str, int] = {}
    for m in measures:
        if m.is_hidden:
            continue
        k = m.additivity.value if m.additivity else Additivity.UNDETERMINED.value
        add_breakdown[k] = add_breakdown.get(k, 0) + 1

    cat_breakdown: Dict[str, int] = {}
    for d in dimensions:
        k = d.dimension_category.value if d.dimension_category else DimensionCategory.OTHER.value
        cat_breakdown[k] = cat_breakdown.get(k, 0) + 1

    if hidden_measures:
        notes.append(
            f"Excluded {len(hidden_measures)} hidden technical helper measure(s) from KPI candidates: "
            + ", ".join(m.technical_name for m in hidden_measures)
            + "."
        )
    if any(m.currency_field for m in kpi_measures):
        curr_fields = sorted({m.currency_field for m in kpi_measures if m.currency_field})
        notes.append(
            f"Monetary measures reference currency field(s) {', '.join(curr_fields)}. "
            "Include a currency filter when aggregating across records."
        )
    if any(m.additivity == Additivity.SEMI_ADDITIVE for m in kpi_measures):
        notes.append("Semi-additive measure(s) detected: avoid summing across time periods.")
    if any(m.additivity == Additivity.NON_ADDITIVE for m in kpi_measures):
        notes.append("Non-additive measure(s) detected: recompute ratios/averages/distinct counts instead of summing.")

    summary = ClassificationSummary(
        total_fields=len(classified_fields),
        measure_count=len(measures),
        kpi_suitable_measure_count=len(kpi_measures),
        hidden_measure_count=len(hidden_measures),
        dimension_count=len(dimensions),
        time_dimension_count=len(time_dims),
        hierarchy_count=len(hierarchies),
        additivity_breakdown=add_breakdown,
        dimension_category_breakdown=cat_breakdown,
        has_time=len(time_dims) > 0,
        has_geography=cat_breakdown.get(DimensionCategory.GEOGRAPHY.value, 0) > 0,
        has_organization=cat_breakdown.get(DimensionCategory.ORGANIZATION.value, 0) > 0,
        has_product=cat_breakdown.get(DimensionCategory.PRODUCT.value, 0) > 0,
        has_relationships=len(extracted.relationships) > 0,
    )

    return ClassifiedModel(
        model_id=extracted.model_id,
        space_id=extracted.space_id,
        display_name=extracted.display_name,
        description=extracted.description,
        source_type=extracted.source_type,
        is_sample=extracted.is_sample,
        entity_name=extracted.entity_name,
        fields=classified_fields,
        measures=measures,
        kpi_suitable_measures=kpi_measures,
        dimensions=dimensions,
        time_dimensions=time_dims,
        relationships=extracted.relationships,
        summary=summary,
        classification_notes=notes,
    )
