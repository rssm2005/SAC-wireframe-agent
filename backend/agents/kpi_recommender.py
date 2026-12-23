"""
AI KPI Recommendation Engine (Metadata-Only, Strictly Validated).

Passes ONLY extracted metadata and automatic classification signals to Gemini
(via the existing `clients/llm_client.py` fallback chain). Zero actual or
simulated data rows are ever included in any prompt.

All generated KPI specifications are strictly validated against the model's
classified measures, dimensions, additivity rules, and supported ECharts types.
"""

from __future__ import annotations
import hashlib
import json
import re
from typing import Any, Dict, List, Optional, Set, Tuple
from pydantic import BaseModel, Field
from rich.console import Console

import config
from agents.classifier import Additivity, ClassifiedField, ClassifiedModel, DimensionCategory
from clients.llm_client import generate_recommendation
from utils.sac_visualization_registry import (
    REGISTRY_VERSION as SAC_REGISTRY_VERSION,
    get_allowed_chart_ids,
    resolve_sac_chart_type,
)

console = Console()

SUPPORTED_CHARTS = set(get_allowed_chart_ids())

FORMULA_KEYWORDS = {
    "SUM", "AVG", "MIN", "MAX", "COUNT", "COUNT_DISTINCT", "ABS", "ROUND",
    "NULLIF", "COALESCE", "IF", "CASE", "WHEN", "THEN", "ELSE", "END",
    "DIV", "MOD", "AND", "OR", "NOT", "CAST", "AS", "DECIMAL", "FLOAT",
}


class KpiRecommendation(BaseModel):
    kpi_id: str
    kpi_name: str
    source_measure: str
    source_measures: List[str] = Field(default_factory=list)
    business_explanation: str
    formula: Optional[str] = None
    is_derived: bool = False
    aggregation: str = "SUM"
    additivity: str = "undetermined"
    unit: Optional[str] = None
    currency_field: Optional[str] = None
    unit_field: Optional[str] = None
    format_hint: str = "number"                  # currency, percent, duration, integer, number
    suitable_dimensions: List[str] = Field(default_factory=list)
    recommended_chart: str = "bar_column"
    reason_for_selection: str
    additivity_warning: Optional[str] = None
    validation_status: str = "valid"             # valid, repaired, rejected
    validation_notes: List[str] = Field(default_factory=list)
    sac_compatible: bool = True
    sac_registry_version: str = SAC_REGISTRY_VERSION


class LlmIsolationAudit(BaseModel):
    data_rows_sent_to_llm: int = 0
    prompt_contains_sample_records: bool = False
    metadata_fields_sent: int = 0
    relationships_sent: int = 0
    prompt_sha256: str = ""
    isolation_policy: str = "Metadata and semantic classifications only. Actual and simulated data rows are strictly excluded."


class KpiValidationReport(BaseModel):
    total_candidates: int = 0
    accepted_count: int = 0
    repaired_count: int = 0
    rejected_count: int = 0
    rejected_reasons: List[str] = Field(default_factory=list)


class KpiRecommendationResponse(BaseModel):
    model_id: str
    generation_source: str                       # "gemini" or "metadata_fallback"
    llm_status_message: str
    kpis: List[KpiRecommendation] = Field(default_factory=list)
    validation: KpiValidationReport
    llm_isolation: LlmIsolationAudit


def _format_hint_for_measure(m: ClassifiedField, is_pct_formula: bool = False) -> str:
    if is_pct_formula or (m.unit or "").upper() in ("%", "PCT", "PERCENT"):
        return "percent"
    if m.semantic_type == "currency":
        return "currency"
    if m.semantic_type == "duration":
        return "duration"
    if m.semantic_type in ("count",) or (m.data_type == "integer" and not m.currency_field):
        return "integer"
    return "number"


def _normalize_chart_id(
    raw_chart: Optional[str],
    has_time: bool,
    dim_count: int,
    measure_count: int,
    semantic_type: Optional[str],
) -> Tuple[str, bool, Optional[str]]:
    return resolve_sac_chart_type(
        raw_chart,
        has_time=has_time,
        dim_count=dim_count,
        measure_count=measure_count,
        semantic_type=semantic_type,
    )


def _extract_formula_identifiers(formula: str) -> List[str]:
    # Remove single-quoted strings if any
    cleaned = re.sub(r"'[^']*'", "", formula)
    tokens = re.findall(r"\b[A-Za-z_][A-Za-z0-9_]*\b", cleaned)
    return [t for t in tokens if t.upper() not in FORMULA_KEYWORDS]


def _pick_default_dimensions(
    model: ClassifiedModel,
    measure: ClassifiedField,
    limit: int = 3,
) -> List[str]:
    dims = [d for d in model.dimensions if not d.is_hidden and d.dimension_category != DimensionCategory.CURRENCY_UNIT]
    selected: List[str] = []

    def _add_first(cat: DimensionCategory, prefer_granularity: Optional[Tuple[str, ...]] = None) -> None:
        cands = [d for d in dims if d.dimension_category == cat and d.technical_name not in selected]
        if not cands:
            return
        if prefer_granularity:
            for kw in prefer_granularity:
                match = next((d for d in cands if kw in (d.label or "").lower() or kw in json.dumps(d.annotations).lower()), None)
                if match:
                    selected.append(match.technical_name)
                    return
        selected.append(cands[0].technical_name)

    _add_first(DimensionCategory.TIME, ("year-month", "yearmonth", "quarter", "date"))
    if measure.semantic_type in ("currency", "quantity"):
        _add_first(DimensionCategory.PRODUCT, ("category", "group"))
        _add_first(DimensionCategory.GEOGRAPHY, ("region", "country"))
        _add_first(DimensionCategory.ORGANIZATION)
        _add_first(DimensionCategory.PARTNER, ("segment",))
    elif measure.semantic_type in ("duration", "count"):
        _add_first(DimensionCategory.STATUS)
        _add_first(DimensionCategory.GEOGRAPHY, ("region", "country"))
        _add_first(DimensionCategory.ORGANIZATION)
    else:
        _add_first(DimensionCategory.ORGANIZATION)
        _add_first(DimensionCategory.GEOGRAPHY, ("region", "country"))
        _add_first(DimensionCategory.PRODUCT, ("category", "group"))

    if len(selected) < limit:
        for d in dims:
            if d.technical_name not in selected and d.dimension_category not in (DimensionCategory.DOCUMENT,):
                selected.append(d.technical_name)
            if len(selected) >= limit:
                break

    return selected[:limit]


def _build_metadata_only_payload(model: ClassifiedModel) -> Dict[str, Any]:
    """
    Construct a strictly metadata-only dictionary for the LLM prompt.
    Guaranteed to contain ZERO actual or simulated row values.
    """
    return {
        "model_id": model.model_id,
        "display_name": model.display_name,
        "description": model.description,
        "source_type": model.source_type,
        "measures": [
            {
                "technical_name": m.technical_name,
                "label": m.label,
                "description": m.description,
                "data_type": m.data_type,
                "aggregation": m.aggregation,
                "additivity": m.additivity.value if m.additivity else "undetermined",
                "semantic_type": m.semantic_type,
                "unit": m.unit,
                "currency_field": m.currency_field,
                "unit_field": m.unit_field,
                "kpi_suitable": m.kpi_suitable,
                "kpi_caveats": m.kpi_caveats,
            }
            for m in model.measures
            if not m.is_hidden
        ],
        "dimensions": [
            {
                "technical_name": d.technical_name,
                "label": d.label,
                "description": d.description,
                "data_type": d.data_type,
                "role": d.role.value,
                "dimension_category": d.dimension_category.value if d.dimension_category else "other",
                "is_key": d.is_key,
                "source_relationship": d.source_relationship,
            }
            for d in model.dimensions
            if not d.is_hidden
        ],
        "relationships": [
            {
                "name": r.name,
                "source_field": r.source_field,
                "target_entity": r.target_entity,
                "target_field": r.target_field,
                "cardinality": r.cardinality,
            }
            for r in model.relationships
        ],
        "summary": model.summary.model_dump(),
    }


def _validate_kpi_candidate(
    raw: Dict[str, Any],
    idx: int,
    model: ClassifiedModel,
    valid_measures: Dict[str, ClassifiedField],
    valid_dimensions: Dict[str, ClassifiedField],
) -> Tuple[Optional[KpiRecommendation], Optional[str]]:
    """
    Strictly validate a single KPI candidate against classified model metadata.
    Never allows invented measures, hidden fields, unknown dimensions, or
    unsupported formulas referencing nonexistent columns.
    """
    kpi_name = str(raw.get("kpi_name") or raw.get("name") or "").strip()
    if not kpi_name:
        return None, f"Candidate #{idx + 1}: missing kpi_name."

    src_primary = str(raw.get("source_measure") or "").strip()
    raw_sources = raw.get("source_measures")
    source_list: List[str] = []
    if isinstance(raw_sources, list):
        source_list = [str(s).strip() for s in raw_sources if str(s).strip()]
    if src_primary and src_primary not in source_list:
        source_list.insert(0, src_primary)
    elif not src_primary and source_list:
        src_primary = source_list[0]

    # Case-insensitive lookup helper
    meas_lower = {k.lower(): k for k in valid_measures}
    dim_lower = {k.lower(): k for k in valid_dimensions}

    notes: List[str] = []
    status = "valid"

    resolved_primary = valid_measures.get(src_primary) and src_primary or meas_lower.get(src_primary.lower())
    if not resolved_primary:
        return None, f"Candidate '{kpi_name}': source_measure '{src_primary}' does not exist or is hidden/unsuitable."
    if resolved_primary != src_primary:
        notes.append(f"Aligned source_measure '{src_primary}' -> '{resolved_primary}'.")
        status = "repaired"

    resolved_sources: List[str] = []
    for s in source_list:
        match = s if s in valid_measures else meas_lower.get(s.lower())
        if not match:
            return None, f"Candidate '{kpi_name}': referenced measure '{s}' does not exist or is excluded."
        if match not in resolved_sources:
            resolved_sources.append(match)
    if resolved_primary not in resolved_sources:
        resolved_sources.insert(0, resolved_primary)

    measure_obj = valid_measures[resolved_primary]

    # Validate formula (do not invent unsupported calculations)
    formula_raw = raw.get("formula")
    formula: Optional[str] = str(formula_raw).strip() if formula_raw not in (None, "", "null", "None", "N/A") else None
    is_derived = False
    is_pct_formula = False

    if formula:
        identifiers = _extract_formula_identifiers(formula)
        unknown_ids = [
            tok for tok in identifiers
            if tok not in valid_measures and tok.lower() not in meas_lower
        ]
        if unknown_ids:
            return None, (
                f"Candidate '{kpi_name}': formula '{formula}' references unsupported field(s): "
                + ", ".join(unknown_ids)
                + "."
            )
        # Ensure all formula measure tokens are captured in resolved_sources
        for tok in identifiers:
            canon = tok if tok in valid_measures else meas_lower[tok.lower()]
            if canon not in resolved_sources:
                resolved_sources.append(canon)
        # Determine if derived calculation differs from a trivial single-field aggregation
        distinct_formula_measures = {
            tok if tok in valid_measures else meas_lower[tok.lower()]
            for tok in identifiers
        }
        has_operator = any(op in formula for op in ("+", "-", "*", "/"))
        if len(distinct_formula_measures) >= 2 or has_operator:
            is_derived = True
            if "* 100" in formula or "*100" in formula or "%" in formula:
                is_pct_formula = True
        else:
            # Simple single-field aggregation string -> treat as direct KPI
            formula = None

    # Validate suitable dimensions
    raw_dims = raw.get("suitable_dimensions") or []
    if not isinstance(raw_dims, list):
        raw_dims = []
    valid_dim_names: List[str] = []
    dropped_dims: List[str] = []
    for d in raw_dims:
        d_str = str(d).strip()
        if not d_str:
            continue
        match = d_str if d_str in valid_dimensions else dim_lower.get(d_str.lower())
        if match and valid_dimensions[match].dimension_category != DimensionCategory.CURRENCY_UNIT:
            if match not in valid_dim_names:
                valid_dim_names.append(match)
        else:
            dropped_dims.append(d_str)

    if dropped_dims:
        notes.append(f"Removed unsupported/descriptor dimension(s): {', '.join(dropped_dims)}.")
        status = "repaired"

    if not valid_dim_names:
        valid_dim_names = _pick_default_dimensions(model, measure_obj)
        if valid_dim_names:
            notes.append("Populated suitable_dimensions from classified model dimensions.")
            status = "repaired"

    has_time_in_dims = any(
        valid_dimensions[d].dimension_category == DimensionCategory.TIME
        for d in valid_dim_names
    )

    rec_chart, was_remapped, remap_reason = _normalize_chart_id(
        raw.get("recommended_chart"),
        has_time=has_time_in_dims or model.summary.has_time,
        dim_count=len(valid_dim_names),
        measure_count=len(resolved_sources),
        semantic_type="ratio" if is_pct_formula else measure_obj.semantic_type,
    )
    if was_remapped:
        notes.append(remap_reason or f"Remapped chart '{raw.get('recommended_chart')}' -> SAC-compatible '{rec_chart}'.")
        status = "repaired"

    agg = str(raw.get("aggregation") or measure_obj.aggregation or ("FORMULA" if is_derived else "SUM")).upper()
    if agg not in {"SUM", "AVG", "MIN", "MAX", "LAST", "FIRST", "COUNT", "COUNT_DISTINCT", "FORMULA"}:
        agg = measure_obj.aggregation or ("FORMULA" if is_derived else "SUM")

    additivity = (
        Additivity.NON_ADDITIVE.value
        if (is_derived and ("/" in (formula or "") or is_pct_formula))
        else (measure_obj.additivity.value if measure_obj.additivity else Additivity.UNDETERMINED.value)
    )

    additivity_warning: Optional[str] = None
    if additivity == Additivity.SEMI_ADDITIVE.value:
        additivity_warning = "Semi-additive snapshot metric: use latest period value instead of summing across time."
    elif additivity == Additivity.NON_ADDITIVE.value:
        additivity_warning = "Non-additive metric: recompute ratio/average/distinct count at target grain instead of summing."
    elif measure_obj.currency_field:
        additivity_warning = f"Currency-bound ({measure_obj.currency_field}): filter to a single currency or apply FX conversion."

    unit = "%" if is_pct_formula else measure_obj.unit
    format_hint = _format_hint_for_measure(measure_obj, is_pct_formula=is_pct_formula)

    explanation = str(raw.get("business_explanation") or measure_obj.description or f"Tracks {measure_obj.label} across business dimensions.").strip()
    reason = str(raw.get("reason_for_selection") or measure_obj.kpi_suitability_reason or "High-value KPI-suitable measure identified from metadata.").strip()

    slug = re.sub(r"[^a-z0-9]+", "_", kpi_name.lower()).strip("_") or f"kpi_{idx + 1}"

    return KpiRecommendation(
        kpi_id=f"kpi_{slug}",
        kpi_name=kpi_name,
        source_measure=resolved_primary,
        source_measures=resolved_sources,
        business_explanation=explanation,
        formula=formula,
        is_derived=is_derived,
        aggregation=agg,
        additivity=additivity,
        unit=unit,
        currency_field=None if is_pct_formula else measure_obj.currency_field,
        unit_field=None if is_pct_formula else measure_obj.unit_field,
        format_hint=format_hint,
        suitable_dimensions=valid_dim_names[:4],
        recommended_chart=rec_chart,
        reason_for_selection=reason,
        additivity_warning=additivity_warning,
        validation_status=status,
        validation_notes=notes,
        sac_compatible=True,
        sac_registry_version=SAC_REGISTRY_VERSION,
    ), None


def _synthesize_metadata_fallback_kpis(
    model: ClassifiedModel,
    target_max: int = 6,
) -> List[Dict[str, Any]]:
    """
    Generic metadata-driven fallback used ONLY when Gemini is unavailable or no
    GEMINI_API_KEY is configured. Contains ZERO hardcoded model fields, KPI names,
    or business domains — operates purely on classified metadata properties.
    """
    candidates = list(model.kpi_suitable_measures)
    if not candidates:
        return []

    # Prioritize diverse semantic types (currency, ratio, quantity, duration, count, numeric)
    selected: List[ClassifiedField] = []
    seen_types: Set[str] = set()
    for m in candidates:
        st = m.semantic_type or "numeric"
        if st not in seen_types:
            selected.append(m)
            seen_types.add(st)
        if len(selected) >= target_max:
            break
    if len(selected) < target_max:
        for m in candidates:
            if m not in selected:
                selected.append(m)
            if len(selected) >= target_max:
                break

    raw_recs: List[Dict[str, Any]] = []
    chart_cycle = ["time_series", "bar_column", "donut", "line", "stacked_bar_column", "area"]
    for i, m in enumerate(selected):
        dims = _pick_default_dimensions(model, m, limit=3)
        has_time = any(
            d.dimension_category == DimensionCategory.TIME and d.technical_name in dims
            for d in model.dimensions
        )
        if i == 0 and has_time:
            chart = "time_series"
        elif m.semantic_type == "ratio":
            chart = "line" if has_time else "bar_column"
        elif m.semantic_type == "duration":
            chart = "bar_column"
        elif m.additivity == Additivity.SEMI_ADDITIVE:
            chart = "area" if has_time else "bar_column"
        elif m.semantic_type == "quantity":
            chart = "stacked_bar_column" if len(dims) >= 1 else "bar_column"
        else:
            chart = chart_cycle[i % len(chart_cycle)]
            if chart in ("time_series", "area", "line") and not has_time:
                chart = "bar_column"

        agg = m.aggregation or ("SUM" if m.additivity == Additivity.ADDITIVE else "AVG")
        raw_recs.append({
            "kpi_name": m.label,
            "source_measure": m.technical_name,
            "source_measures": [m.technical_name],
            "business_explanation": m.description or f"Measures {m.label} across analytical dimensions.",
            "formula": None,
            "aggregation": agg,
            "suitable_dimensions": dims,
            "recommended_chart": chart,
            "reason_for_selection": m.kpi_suitability_reason or f"Selected from classified {m.semantic_type} measures ({m.additivity.value if m.additivity else 'undetermined'}).",
        })

    return raw_recs


def _parse_llm_json(response_text: str) -> List[Dict[str, Any]]:
    cleaned = response_text.strip()
    if cleaned.startswith("```json"):
        cleaned = cleaned[7:]
    if cleaned.startswith("```"):
        cleaned = cleaned[3:]
    if cleaned.endswith("```"):
        cleaned = cleaned[:-3]
    cleaned = cleaned.strip()

    try:
        parsed = json.loads(cleaned)
    except json.JSONDecodeError:
        match = re.search(r"\[\s*\{.*\}\s*\]", cleaned, re.DOTALL)
        if not match:
            raise
        parsed = json.loads(match.group(0))

    if isinstance(parsed, dict):
        for key in ("kpis", "recommendations", "kpi_recommendations", "items", "data"):
            if isinstance(parsed.get(key), list):
                return parsed[key]
        for v in parsed.values():
            if isinstance(v, list):
                return v
        return []
    return parsed if isinstance(parsed, list) else []


def recommend_kpis(
    classified_model: ClassifiedModel,
    target_min: int = 5,
    target_max: int = 6,
) -> KpiRecommendationResponse:
    """
    Recommend and strictly validate 5–6 business KPIs from classified metadata ONLY.
    Sample or live data records are never accepted or passed into this function.
    """
    metadata_payload = _build_metadata_only_payload(classified_model)
    valid_measures = {
        m.technical_name: m
        for m in classified_model.kpi_suitable_measures
        if not m.is_hidden
    }
    valid_dimensions = {
        d.technical_name: d
        for d in classified_model.dimensions
        if not d.is_hidden
    }

    system_prompt = f"""You are an enterprise SAP Analytics & BI Architect.
Analyze ONLY the provided analytical model metadata and automatic classifications (no raw data rows are provided by design).

Recommend the best {target_min} to {target_max} executive KPIs grounded strictly in the model's KPI-suitable measures and dimensions.

STRICT RULES:
1. NEVER invent measures, columns, or calculations unsupported by the metadata.
2. NEVER reference hidden or non-KPI-suitable measures.
3. For direct measures, set "formula": null. For derived KPIs (e.g., difference or percentage ratio), write a clear arithmetic formula using ONLY exact measure technical_name identifiers from the metadata (e.g., "(MeasureA - MeasureB) / MeasureA * 100").
4. Respect additivity: flag semi-additive snapshots (LAST/SNAPSHOT) and non-additive ratios/averages/distinct counts appropriately.
5. Select 2 to 3 exact dimension technical_name values from the metadata for "suitable_dimensions". Do NOT include currency/unit descriptor fields.
6. Choose "recommended_chart" strictly from: {sorted(SUPPORTED_CHARTS)}.
7. Output a valid JSON object: {{"kpis": [ ... ]}} with NO markdown fences.

Each object inside "kpis" MUST include:
- "kpi_name": concise executive title (2-5 words)
- "source_measure": primary exact measure technical_name
- "source_measures": array of all exact measure technical_name values used
- "business_explanation": clear business meaning in 1-2 sentences
- "formula": arithmetic formula using exact technical_name fields, or null if direct aggregation
- "aggregation": SUM, AVG, MIN, MAX, LAST, FIRST, COUNT, COUNT_DISTINCT, or FORMULA
- "suitable_dimensions": array of 2-3 exact dimension technical_name values
- "recommended_chart": valid chart ID from the allowed list
- "reason_for_selection": why this KPI and visualization were prioritized based on metadata signals"""

    user_prompt = (
        "EXTRACTED METADATA & AUTOMATIC CLASSIFICATION (NO DATA ROWS):\n"
        + json.dumps(metadata_payload, indent=2)
    )

    prompt_digest = hashlib.sha256((system_prompt + "\n" + user_prompt).encode("utf-8")).hexdigest()
    isolation_audit = LlmIsolationAudit(
        data_rows_sent_to_llm=0,
        prompt_contains_sample_records=False,
        metadata_fields_sent=len(metadata_payload["measures"]) + len(metadata_payload["dimensions"]),
        relationships_sent=len(metadata_payload["relationships"]),
        prompt_sha256=prompt_digest,
    )

    has_llm_key = bool(config.GEMINI_API_KEY or config.GEMINI_API_KEY_2 or config.GROQ_API_KEY or config.OPENROUTER_API_KEY)
    raw_candidates: List[Dict[str, Any]] = []
    generation_source = "metadata_fallback"
    llm_status_message = ""

    if has_llm_key:
        try:
            console.print(f"[cyan][KPI Recommender] Sending metadata-only prompt (0 data rows) to Gemini for {classified_model.model_id}...[/cyan]")
            response_text = generate_recommendation(system_prompt, user_prompt)
            if response_text:
                parsed = _parse_llm_json(response_text)
                if parsed:
                    raw_candidates = parsed
                    generation_source = "gemini"
                    llm_status_message = "KPIs recommended by Gemini using extracted metadata and classifications only (0 data rows sent)."
                else:
                    llm_status_message = "LLM returned an empty KPI list; used metadata-driven fallback."
            else:
                llm_status_message = "Configured LLM providers were unavailable; used metadata-driven fallback."
        except Exception as exc:
            console.print(f"[yellow][KPI Recommender] LLM call failed ({exc}); using metadata-driven fallback.[/yellow]")
            llm_status_message = f"LLM call failed; used metadata-driven fallback ({exc})."
    else:
        llm_status_message = "No GEMINI_API_KEY configured in environment; generated metadata-driven fallback KPIs without calling external LLM."

    if not raw_candidates:
        raw_candidates = _synthesize_metadata_fallback_kpis(classified_model, target_max=target_max)

    accepted: List[KpiRecommendation] = []
    rejected_reasons: List[str] = []
    repaired_count = 0
    seen_names: Set[str] = set()
    seen_signatures: Set[Tuple[str, Optional[str]]] = set()

    for idx, raw_item in enumerate(raw_candidates):
        if not isinstance(raw_item, dict):
            rejected_reasons.append(f"Candidate #{idx + 1}: not a JSON object.")
            continue
        rec, err = _validate_kpi_candidate(raw_item, idx, classified_model, valid_measures, valid_dimensions)
        if err or rec is None:
            rejected_reasons.append(err or f"Candidate #{idx + 1}: invalid.")
            continue
        name_key = rec.kpi_name.lower()
        sig = (rec.source_measure, rec.formula)
        if name_key in seen_names or sig in seen_signatures:
            rejected_reasons.append(f"Candidate '{rec.kpi_name}': duplicate KPI skipped.")
            continue
        seen_names.add(name_key)
        seen_signatures.add(sig)
        if rec.validation_status == "repaired":
            repaired_count += 1
        accepted.append(rec)
        if len(accepted) >= target_max:
            break

    # If LLM produced fewer than target_min valid KPIs after strict validation, top up from metadata-driven fallback
    if len(accepted) < target_min and len(valid_measures) >= target_min:
        fallback_items = _synthesize_metadata_fallback_kpis(classified_model, target_max=len(valid_measures))
        for idx, fb in enumerate(fallback_items):
            if len(accepted) >= target_min:
                break
            rec, err = _validate_kpi_candidate(fb, idx, classified_model, valid_measures, valid_dimensions)
            if rec and rec.kpi_name.lower() not in seen_names and (rec.source_measure, rec.formula) not in seen_signatures:
                rec.validation_notes.append("Added to meet minimum KPI recommendation target.")
                accepted.append(rec)
                seen_names.add(rec.kpi_name.lower())
                seen_signatures.add((rec.source_measure, rec.formula))

    validation = KpiValidationReport(
        total_candidates=len(raw_candidates),
        accepted_count=len(accepted),
        repaired_count=repaired_count,
        rejected_count=len(rejected_reasons),
        rejected_reasons=rejected_reasons,
    )

    return KpiRecommendationResponse(
        model_id=classified_model.model_id,
        generation_source=generation_source,
        llm_status_message=llm_status_message,
        kpis=accepted,
        validation=validation,
        llm_isolation=isolation_audit,
    )
