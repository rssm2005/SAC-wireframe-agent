"""
FastAPI routes for SAP Analytical Model Metadata & Sample Data (CDS OData V2).
"""

from __future__ import annotations

import json
import re
from typing import Any, Dict, List, Optional
from urllib.parse import quote

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import JSONResponse, Response

from cds_connector.client import SAPODataError, sap_cds_client
from cds_connector.edmx_parser import (
    EntitySetNotFoundError,
    list_entity_sets,
    parse_model_metadata,
)

router = APIRouter(prefix="/api", tags=["SAP CDS Analytical Models"])

NUMERIC_EDM_TYPES = {
    "Edm.Decimal",
    "Edm.Double",
    "Edm.Single",
    "Edm.Int16",
    "Edm.Int32",
    "Edm.Int64",
    "Edm.Byte",
    "Edm.SByte",
}


def _error_response(exc: SAPODataError) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status_code,
        content={"detail": exc.detail, "url": exc.url},
    )


def format_odata_v2_literal(value: Any, edm_type: str) -> str:
    """Format a Python/JSON value as an OData V2 literal based on Edm type."""
    if value is None:
        return "null"

    s = str(value).strip()
    t = (edm_type or "").strip()

    if t == "Edm.DateTime":
        # Accept YYYY-MM-DD or YYYY-MM-DDTHH:MM:SS
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", s):
            return f"datetime'{s}T00:00:00'"
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}", s):
            return f"datetime'{s}'"
        return f"datetime'{s}'"

    if t == "Edm.DateTimeOffset":
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", s):
            return f"datetimeoffset'{s}T00:00:00Z'"
        return f"datetimeoffset'{s}'"

    if t == "Edm.Time":
        return f"time'{s}'"

    if t == "Edm.Guid":
        return f"guid'{s}'"

    if t == "Edm.Boolean":
        return "true" if s.lower() in ("true", "1", "yes") else "false"

    if t in NUMERIC_EDM_TYPES:
        return s

    # Default: Edm.String and any other string-like type
    escaped = s.replace("'", "''")
    return f"'{escaped}'"


def _strip_odata_stubs(obj: Any) -> Any:
    """Recursively strip __metadata and __deferred stubs from OData V2 JSON results."""
    if isinstance(obj, list):
        return [_strip_odata_stubs(item) for item in obj]
    if isinstance(obj, dict):
        cleaned: Dict[str, Any] = {}
        for k, v in obj.items():
            if k == "__metadata":
                continue
            if isinstance(v, dict) and "__deferred" in v:
                continue
            cleaned[k] = _strip_odata_stubs(v)
        return cleaned
    return obj


def _default_aggregate_select(meta: Dict[str, Any]) -> List[str]:
    """Default $select for aggregate models: first 3 dims + first 3 measures + their sap:unit fields."""
    dims = [d["name"] for d in meta.get("dimensions", [])[:3]]
    selected_measures = meta.get("measures", [])[:3]
    meas_names = [m["name"] for m in selected_measures]
    unit_names = [m["sap_unit"] for m in selected_measures if m.get("sap_unit")]

    seen = set()
    ordered: List[str] = []
    for col in [*dims, *meas_names, *unit_names]:
        if col and col not in seen:
            seen.add(col)
            ordered.append(col)
    return ordered


def _parse_json_param(raw: Optional[str], param_name: str) -> Dict[str, Any]:
    if not raw or not raw.strip():
        return {}
    try:
        parsed = json.loads(raw)
        if not isinstance(parsed, dict):
            raise ValueError(f"{param_name} must be a JSON object")
        return parsed
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid '{param_name}' JSON: {exc}") from exc


@router.get("/models")
async def get_models(refresh: bool = Query(False)):
    """List all EntitySets in $metadata along with cache status."""
    try:
        xml_bytes = await sap_cds_client.get_metadata_xml(refresh=refresh)
        models = list_entity_sets(xml_bytes)
        return {
            "models": models,
            "count": len(models),
            "cache": sap_cds_client.get_cache_status(),
            "service_root": sap_cds_client.get_service_root(),
        }
    except SAPODataError as exc:
        return _error_response(exc)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to parse $metadata: {exc}") from exc


@router.get("/metadata/{model_name}")
async def get_model_metadata(model_name: str, refresh: bool = Query(False)):
    """Return parsed metadata JSON for a specific EntitySet (case-insensitive)."""
    try:
        xml_bytes = await sap_cds_client.get_metadata_xml(refresh=refresh)
        return parse_model_metadata(xml_bytes, model_name)
    except SAPODataError as exc:
        return _error_response(exc)
    except EntitySetNotFoundError as exc:
        return JSONResponse(
            status_code=404,
            content={
                "detail": str(exc),
                "close_matches": exc.close_matches,
            },
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to parse metadata for '{model_name}': {exc}") from exc


@router.get("/raw-metadata")
async def get_raw_metadata(refresh: bool = Query(False)):
    """Return raw $metadata XML."""
    try:
        xml_bytes = await sap_cds_client.get_metadata_xml(refresh=refresh)
        return Response(content=xml_bytes, media_type="application/xml")
    except SAPODataError as exc:
        return _error_response(exc)


@router.get("/data/{model_name}")
async def get_model_data(
    model_name: str,
    top: int = Query(20, ge=1, le=500),
    select: Optional[str] = Query(None),
    filter: Optional[str] = Query(None),
    params: Optional[str] = Query(None),
    req_filters: Optional[str] = Query(None),
    refresh: bool = Query(False),
):
    """Fetch sample data for an EntitySet (standard, aggregate, or parameterized CDS query)."""
    try:
        return await fetch_odata_sample_data(
            model_name=model_name,
            top=top,
            select=select,
            filter=filter,
            params=params,
            req_filters=req_filters,
            refresh=refresh,
        )
    except SAPODataError as exc:
        return _error_response(exc)
    except EntitySetNotFoundError as exc:
        return JSONResponse(
            status_code=404,
            content={"detail": str(exc), "close_matches": exc.close_matches},
        )


async def fetch_odata_sample_data(
    model_name: str,
    top: int = 20,
    select: Optional[str] = None,
    filter: Optional[str] = None,
    params: Optional[str] = None,
    req_filters: Optional[str] = None,
    refresh: bool = False,
) -> Dict[str, Any]:
    """Reusable async helper to fetch sample rows for any EntitySet from SAP OData."""
    xml_bytes = await sap_cds_client.get_metadata_xml(refresh=refresh)
    meta = parse_model_metadata(xml_bytes, model_name)

    param_values = _parse_json_param(params, "params")
    req_filter_values = _parse_json_param(req_filters, "req_filters")

    service_root = sap_cds_client.get_service_root()
    canonical_name = meta["model_name"]

    # 1. Build base entity path (parameterized vs direct)
    if meta.get("is_parameterized") and meta.get("parameter_entity_set"):
        param_defs = {p["name"]: p for p in meta.get("parameters", [])}
        missing_mandatory = [
            p["name"]
            for p in meta.get("parameters", [])
            if p.get("mandatory") and (p["name"] not in param_values or str(param_values[p["name"]]).strip() == "")
        ]
        if missing_mandatory:
            raise HTTPException(
                status_code=400,
                detail=f"Missing mandatory CDS query parameter(s): {', '.join(missing_mandatory)}",
            )

        key_pairs: List[str] = []
        for p_name, p_val in param_values.items():
            if p_val is None or str(p_val).strip() == "":
                continue
            p_type = param_defs.get(p_name, {}).get("type", "Edm.String")
            literal = format_odata_v2_literal(p_val, p_type)
            encoded_literal = quote(literal, safe="'():")
            key_pairs.append(f"{p_name}={encoded_literal}")

        param_es = meta["parameter_entity_set"]
        nav_prop = meta.get("results_navigation_property") or "Results"
        base_path = f"{service_root}/{param_es}({','.join(key_pairs)})/{nav_prop}"
    else:
        base_path = f"{service_root}/{canonical_name}"

    # 2. Build $filter from required_filters + user filter
    req_filter_defs = {rf["name"]: rf for rf in meta.get("required_filters", [])}
    all_props = {
        p["name"]: p
        for p in [
            *meta.get("dimensions", []),
            *meta.get("measures", []),
            *meta.get("other_properties", []),
        ]
    }
    filter_clauses: List[str] = []
    for rf_name, rf_val in req_filter_values.items():
        if rf_val is None:
            continue
        rf_def = req_filter_defs.get(rf_name, {})
        edm_type = rf_def.get("type") or all_props.get(rf_name, {}).get("type", "Edm.String")
        if isinstance(rf_val, dict):
            v_from = rf_val.get("from")
            v_to = rf_val.get("to")
            if v_from is not None and str(v_from).strip() != "" and v_to is not None and str(v_to).strip() != "":
                lit_from = format_odata_v2_literal(v_from, edm_type)
                lit_to = format_odata_v2_literal(v_to, edm_type)
                filter_clauses.append(f"{rf_name} ge {lit_from} and {rf_name} le {lit_to}")
            elif v_from is not None and str(v_from).strip() != "":
                filter_clauses.append(f"{rf_name} ge {format_odata_v2_literal(v_from, edm_type)}")
            elif v_to is not None and str(v_to).strip() != "":
                filter_clauses.append(f"{rf_name} le {format_odata_v2_literal(v_to, edm_type)}")
        elif str(rf_val).strip() != "":
            filter_clauses.append(f"{rf_name} eq {format_odata_v2_literal(rf_val, edm_type)}")

    if filter and filter.strip():
        filter_clauses.append(f"({filter.strip()})")

    combined_filter = " and ".join(filter_clauses)

    # 3. Build $select
    select_cols: List[str] = []
    if select and select.strip():
        select_cols = [c.strip() for c in select.split(",") if c.strip()]
    elif meta.get("is_aggregate"):
        select_cols = _default_aggregate_select(meta)

    # 4. Assemble OData V2 query string
    query_parts: List[str] = []
    if select_cols:
        query_parts.append(f"$select={quote(','.join(select_cols), safe=',')}")
    if combined_filter:
        encoded_filter = quote(combined_filter, safe="'():,= ").replace(" ", "%20")
        query_parts.append(f"$filter={encoded_filter}")
    query_parts.append(f"$top={top}")
    query_parts.append("$format=json")
    if not meta.get("is_aggregate"):
        query_parts.append("$inlinecount=allpages")

    request_url = f"{base_path}?{'&'.join(query_parts)}"

    payload = await sap_cds_client.get_json(request_url)

    d_obj = payload.get("d", {})
    if isinstance(d_obj, dict):
        raw_results = d_obj.get("results", [])
        raw_count = d_obj.get("__count")
    elif isinstance(d_obj, list):
        raw_results = d_obj
        raw_count = None
    else:
        raw_results = payload.get("value", [])
        raw_count = None

    rows = _strip_odata_stubs(raw_results if isinstance(raw_results, list) else [])
    count_val: Optional[int] = None
    if raw_count is not None:
        try:
            count_val = int(raw_count)
        except (TypeError, ValueError):
            count_val = None

    return {
        "model_name": canonical_name,
        "url": request_url,
        "count": count_val,
        "row_count": len(rows),
        "rows": rows,
    }
