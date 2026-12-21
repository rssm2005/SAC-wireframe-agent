"""
FastAPI routes for SAP ADT-based CDS Metadata & First-20-Rows Data Preview.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict, Optional

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import HTMLResponse, JSONResponse, PlainTextResponse
from fastapi.templating import Jinja2Templates

from app.adt_client import SAPADTError, resolve_default_cds_params, sap_adt_client
from app.cds_parser import parse_cds_ddl

TEMPLATES_DIR = Path(__file__).resolve().parent.parent / "templates"
templates = Jinja2Templates(directory=str(TEMPLATES_DIR))

router = APIRouter(tags=["SAP ADT CDS Explorer"])


def _adt_error_response(exc: SAPADTError) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status_code,
        content={"detail": exc.detail, "url": exc.url},
    )


def _parse_params_json(raw: Optional[str]) -> Dict[str, Any]:
    if not raw or not raw.strip():
        return {}
    try:
        parsed = json.loads(raw)
        if not isinstance(parsed, dict):
            raise ValueError("params must be a JSON object")
        return parsed
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid 'params' JSON: {exc}") from exc


@router.get("/", response_class=HTMLResponse)
async def adt_explorer_ui(request: Request):
    """Render the SAP ADT CDS Metadata & Data Preview UI."""
    return templates.TemplateResponse(request=request, name="index.html")


@router.get("/api/models")
async def list_adt_models(search: str = Query("*")):
    """Discover CDS views via SAP ADT quickSearch."""
    try:
        hits = await sap_adt_client.search_cds_views(query=search or "*", max_results=50)
        return {
            "models": hits,
            "count": len(hits),
            "service_root": sap_adt_client.get_base_url(),
        }
    except SAPADTError as exc:
        return _adt_error_response(exc)


@router.get("/api/metadata/{model_name}")
async def get_cds_metadata(model_name: str):
    """Fetch CDS DDL source + optional ADT properties and return parsed metadata JSON."""
    try:
        ddl_text, ddl_url = await sap_adt_client.fetch_ddl_source(model_name)
        props = await sap_adt_client.fetch_object_properties(model_name)
        parsed = parse_cds_ddl(ddl_text)
        return {
            **parsed,
            "modelName": parsed.get("view") or model_name.strip().upper(),
            "ddlUrl": ddl_url,
            "adtProperties": props,
        }
    except SAPADTError as exc:
        return _adt_error_response(exc)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to parse CDS metadata for '{model_name}': {exc}") from exc


@router.get("/api/raw-cds/{model_name}", response_class=PlainTextResponse)
async def get_raw_cds(model_name: str):
    """Fetch and return the raw CDS DDL source text."""
    try:
        ddl_text, _ = await sap_adt_client.fetch_ddl_source(model_name)
        return PlainTextResponse(content=ddl_text, media_type="text/plain; charset=utf-8")
    except SAPADTError as exc:
        return _adt_error_response(exc)


@router.get("/api/data/{model_name}")
async def get_cds_data_preview(
    model_name: str,
    top: int = Query(20, ge=1, le=20),
    params: Optional[str] = Query(None),
):
    """Fetch the first <= 20 rows of live data from SAP ADT DataPreview."""
    param_dict = _parse_params_json(params)
    param_types: Dict[str, str] = {}

    try:
        try:
            ddl_text, _ = await sap_adt_client.fetch_ddl_source(model_name)
            parsed = parse_cds_ddl(ddl_text)
            if parsed.get("parameters"):
                param_dict, param_types = resolve_default_cds_params(
                    parsed["parameters"], param_dict
                )
        except SAPADTError:
            pass

        result = await sap_adt_client.fetch_data_preview(
            view_name=model_name,
            top=top,
            params=param_dict,
            param_types=param_types,
        )
        return {
            "modelName": model_name.strip().upper(),
            "appliedParams": param_dict,
            **result,
        }
    except SAPADTError as exc:
        return _adt_error_response(exc)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to fetch data preview for '{model_name}': {exc}") from exc
