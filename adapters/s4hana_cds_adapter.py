"""
SAP S/4HANA CDS Consumption View Adapter & Metadata Extraction Service.

Separates S/4HANA CDS ingestion from SAP Datasphere Analytical Models.
- When S4HANA_BASE_URL + credentials are configured in backend `.env`, connects
  to the authorized SAP S/4HANA OData / Catalog / ADT interfaces.
- When S/4HANA is not configured, exposes the local CDS reference catalog from
  `sample_models/cds/*.xml` and explicitly marks every response as
  `connection_mode="local_cds_reference"` / `is_sample=True` (never claiming
  simulated/reference metadata or rows are live SAP production results).
"""

from __future__ import annotations
from pathlib import Path
from typing import Any, Dict, List, Optional
import xml.etree.ElementTree as ET
import requests
from pydantic import BaseModel, Field

import config
from adapters.base import ExtractedModelMetadata, MetadataAdapter, ModelRelationship, ModelSummary, RawFieldMetadata
from adapters.datasphere_sample_adapter import DatasphereSampleAdapter
from cds_connector.client import sap_cds_client
from cds_connector.edmx_parser import list_entity_sets, parse_model_metadata


CDS_SAMPLE_DIR = Path(__file__).resolve().parent.parent / "sample_models" / "cds"


class CDSViewSummary(ModelSummary):
    """Extended catalog summary for SAP S/4HANA CDS Consumption Views."""
    cds_technical_name: str
    business_area: str = "General"
    view_type: str = "CONSUMPTION"
    analytical_query: bool = True
    connection_mode: str = "local_cds_reference"
    analytical_capabilities: List[str] = Field(default_factory=list)
    measures_count: int = 0
    dimensions_count: int = 0
    time_dimensions_count: int = 0
    associations_count: int = 0


class CDSExtractedPackage(BaseModel):
    """Complete CDS metadata + source definition status + analytical capabilities."""
    metadata: ExtractedModelMetadata
    cds_technical_name: str
    business_area: str = "General"
    view_type: str = "CONSUMPTION"
    connection_mode: str = "local_cds_reference"
    analytical_capabilities: List[str] = Field(default_factory=list)
    ddl_source_available: bool = False
    ddl_source: Optional[str] = None
    ddl_source_limitation: str = (
        "CDS DDL source definition is not exposed over standard OData $metadata endpoints. "
        "Authorized SAP ADT (/sap/bc/adt/ddic/ddl/sources) access is required to retrieve raw DDL source."
    )


class CDSConsumptionViewAdapter(MetadataAdapter):
    """
    Adapter for discovering and extracting SAP S/4HANA CDS Consumption Views.
    """

    source_type = "s4hana_cds"

    def __init__(self, cds_dir: Optional[Path] = None):
        self.cds_dir = Path(cds_dir) if cds_dir else CDS_SAMPLE_DIR
        self._edmx_parser = DatasphereSampleAdapter(sample_dir=self.cds_dir, space_id="S4HANA_LOCAL_REF")

    @staticmethod
    def is_live_configured() -> bool:
        has_sap = bool(
            config.SAP_HOST
            and config.SAP_SERVICE
            and (config.SAP_BEARER_TOKEN or (config.SAP_USER and config.SAP_PASSWORD))
        )
        if has_sap:
            return True
        if config.CDS_DATA_SOURCE != "live":
            return False
        has_base = bool(config.S4HANA_BASE_URL and "your-s4hana-host" not in str(config.S4HANA_BASE_URL))
        has_auth = bool(
            (config.S4HANA_USERNAME and config.S4HANA_PASSWORD)
            or (config.S4HANA_OAUTH_TOKEN_URL and config.S4HANA_OAUTH_CLIENT_ID and config.S4HANA_OAUTH_CLIENT_SECRET)
        )
        return has_base and has_auth

    def get_connection_status(self) -> Dict[str, Any]:
        live = self.is_live_configured()
        return {
            "cds_data_source": "live" if live else config.CDS_DATA_SOURCE,
            "live_s4hana_configured": live,
            "connection_mode": "live_s4hana_odata" if live else "not_configured",
            "adt_source_enabled": bool(live and config.S4HANA_ADT_ENABLED),
            "s4hana_client": config.SAP_CLIENT or config.S4HANA_CLIENT,
            "catalog_service": config.SAP_SERVICE or config.S4HANA_CATALOG_SERVICE,
            "note": (
                f"Connected to live SAP S/4HANA CDS OData service ({config.SAP_SERVICE})."
                if live
                else "SAP CDS connection is not configured in .env (SAP_HOST, SAP_SERVICE, SAP_USER, SAP_PASSWORD)."
            ),
        }

    def _get_live_auth_headers(self) -> Dict[str, str]:
        if config.S4HANA_OAUTH_TOKEN_URL and config.S4HANA_OAUTH_CLIENT_ID and config.S4HANA_OAUTH_CLIENT_SECRET:
            resp = requests.post(
                config.S4HANA_OAUTH_TOKEN_URL,
                data={"grant_type": "client_credentials"},
                auth=(config.S4HANA_OAUTH_CLIENT_ID, config.S4HANA_OAUTH_CLIENT_SECRET),
                timeout=15,
            )
            resp.raise_for_status()
            token = resp.json().get("access_token")
            return {"Authorization": f"Bearer {token}", "Accept": "application/json"}
        return {"Accept": "application/json"}

    def _live_basic_auth(self):
        if config.S4HANA_USERNAME and config.S4HANA_PASSWORD and not config.S4HANA_OAUTH_TOKEN_URL:
            return (config.S4HANA_USERNAME, config.S4HANA_PASSWORD)
        return None

    def _discover_local_files(self) -> Dict[str, Path]:
        if not self.cds_dir.exists():
            return {}
        return {p.stem.upper(): p for p in sorted(self.cds_dir.glob("*.xml"))}

    def _infer_business_area(self, extracted: ExtractedModelMetadata) -> str:
        area = extracted.model_annotations.get("CDS.BusinessArea")
        if area:
            return str(area)
        name = extracted.model_id.lower()
        if "billing" in name or "glaccount" in name or "margin" in name:
            return "Billing & Finance"
        if "purchase" in name or "po" in name or "supplier" in name:
            return "Procurement"
        return "Sales & Distribution"

    def _build_capabilities(self, extracted: ExtractedModelMetadata) -> List[str]:
        caps = []
        if extracted.model_annotations.get("Analytics.query"):
            caps.append("Analytical Query (@Analytics.query)")
        if str(extracted.model_annotations.get("VDM.viewType", "")).upper() == "CONSUMPTION":
            caps.append("VDM Consumption View")
        if any(f.currency_field for f in extracted.fields):
            caps.append("Currency Semantics")
        if any(f.unit_field for f in extracted.fields):
            caps.append("Unit of Measure Semantics")
        if any((f.annotations or {}).get("Common.IsCalendarDate") or (f.annotations or {}).get("Common.IsCalendarYearMonth") for f in extracted.fields):
            caps.append("Time-Series Ready")
        if extracted.relationships:
            caps.append(f"{len(extracted.relationships)} Master Associations")
        return caps

    def _parsed_to_extracted(self, parsed: Dict[str, Any], space_id: Optional[str] = None) -> ExtractedModelMetadata:
        """Convert cds_connector.edmx_parser.parse_model_metadata() output into ExtractedModelMetadata."""
        fields: List[RawFieldMetadata] = []
        pos = 0

        def _add_props(prop_list: List[Dict[str, Any]], role_hint: str) -> None:
            nonlocal pos
            for p in prop_list:
                edm_type = p.get("type", "Edm.String")
                short_type = edm_type.replace("Edm.", "").lower()
                ann: Dict[str, Any] = dict(p.get("raw_annotations") or {})
                if role_hint == "dimension":
                    ann["Analytics.Dimension"] = True
                elif role_hint == "measure":
                    ann["Analytics.Measure"] = True
                if p.get("sap_aggregation_role"):
                    ann["sap:aggregation-role"] = p["sap_aggregation_role"]
                if p.get("sap_label"):
                    ann["Common.Label"] = p["sap_label"]
                if "date" in short_type or "time" in short_type:
                    ann["Common.IsCalendarDate"] = True

                unit_ref = p.get("sap_unit")
                is_currency = bool(unit_ref and "curr" in unit_ref.lower())
                fields.append(RawFieldMetadata(
                    technical_name=p["name"],
                    label=p.get("sap_label") or p["name"],
                    data_type=short_type,
                    edm_type=edm_type,
                    nullable=bool(p.get("nullable", True)),
                    is_key=bool(p.get("is_key", False)),
                    max_length=p["max_length"] if isinstance(p.get("max_length"), int) else None,
                    aggregatable=(role_hint == "measure"),
                    unit_field=None if is_currency else unit_ref,
                    currency_field=unit_ref if is_currency else None,
                    text_field=p.get("sap_text"),
                    annotations=ann,
                    position=pos,
                    entity_set=parsed["model_name"],
                ))
                pos += 1

        _add_props(parsed.get("dimensions", []), "dimension")
        _add_props(parsed.get("measures", []), "measure")
        _add_props(parsed.get("other_properties", []), "other")

        relationships: List[ModelRelationship] = []
        for nav in parsed.get("navigation_properties", []):
            relationships.append(ModelRelationship(
                name=nav.get("name", ""),
                source_entity=parsed["model_name"],
                source_field=nav.get("from_role", ""),
                target_entity=nav.get("target_entity_set") or nav.get("to_role", ""),
                target_field=nav.get("to_role", ""),
                cardinality="N:1",
                description=nav.get("relationship"),
            ))

        model_ann: Dict[str, Any] = {
            "Analytics.query": bool(parsed.get("is_aggregate")),
            "VDM.viewType": "CONSUMPTION",
            "sap:semantics": parsed.get("sap_semantics"),
            "is_parameterized": bool(parsed.get("is_parameterized")),
            "parameter_entity_set": parsed.get("parameter_entity_set"),
            "parameters": parsed.get("parameters", []),
            "required_filters": parsed.get("required_filters", []),
        }

        return ExtractedModelMetadata(
            model_id=parsed["model_name"],
            space_id=space_id or f"SAP_{config.SAP_CLIENT or '100'}",
            display_name=parsed.get("sap_label") or parsed["model_name"],
            description=f"SAP S/4HANA CDS OData EntitySet ({parsed.get('entity_type', '')})",
            source_type=self.source_type,
            is_sample=False,
            entity_name=parsed.get("entity_type") or parsed["model_name"],
            odata_version="2.0",
            fields=fields,
            relationships=relationships,
            model_annotations=model_ann,
        )

    async def list_views_live(
        self,
        search: Optional[str] = None,
        business_area: Optional[str] = None,
    ) -> List[CDSViewSummary]:
        """Discover all exposed EntitySets from live SAP $metadata (no demo models)."""
        xml_bytes = await sap_cds_client.get_metadata_xml()
        entity_sets = list_entity_sets(xml_bytes)
        views: List[CDSViewSummary] = []

        for es in entity_sets:
            name = es["name"]
            try:
                parsed = parse_model_metadata(xml_bytes, name)
                extracted = self._parsed_to_extracted(parsed)
                meas_cnt = len(parsed.get("measures", []))
                dim_cnt = len(parsed.get("dimensions", []))
                time_cnt = sum(
                    1 for f in extracted.fields
                    if (f.annotations or {}).get("Common.IsCalendarDate")
                )
                caps = self._build_capabilities(extracted)
                if parsed.get("is_parameterized"):
                    caps.append("Parameterized Query")
                rel_cnt = len(extracted.relationships)
                disp = parsed.get("sap_label") or name
            except Exception:
                meas_cnt, dim_cnt, time_cnt, rel_cnt = 0, 0, 0, 0
                caps = ["OData V2 EntitySet"]
                disp = es.get("sap_label") or name

            views.append(CDSViewSummary(
                model_id=name,
                cds_technical_name=name,
                space_id=f"SAP_{config.SAP_CLIENT or '100'}",
                display_name=disp,
                description=f"Exposed SAP OData EntitySet ({es.get('entity_type', '')})",
                source_type=self.source_type,
                is_sample=False,
                field_count=meas_cnt + dim_cnt,
                relationship_count=rel_cnt,
                business_area=config.SAP_SERVICE or "SAP S/4HANA Live",
                view_type="CONSUMPTION",
                analytical_query=bool(es.get("is_aggregate")),
                connection_mode="live_s4hana_odata",
                analytical_capabilities=caps,
                measures_count=meas_cnt,
                dimensions_count=dim_cnt,
                time_dimensions_count=time_cnt,
                associations_count=rel_cnt,
            ))

        if business_area and business_area.lower() != "all":
            views = [v for v in views if v.business_area.lower() == business_area.lower()]

        if search and search.strip():
            q = search.strip().lower()
            views = [
                v for v in views
                if q in v.cds_technical_name.lower()
                or q in (v.display_name or "").lower()
                or q in (v.description or "").lower()
            ]

        return views

    async def extract_metadata_live(
        self, model_id: str, space_id: Optional[str] = None
    ) -> ExtractedModelMetadata:
        xml_bytes = await sap_cds_client.get_metadata_xml()
        parsed = parse_model_metadata(xml_bytes, model_id)
        return self._parsed_to_extracted(parsed, space_id=space_id)

    def list_views(
        self,
        search: Optional[str] = None,
        business_area: Optional[str] = None,
    ) -> List[CDSViewSummary]:
        views: List[CDSViewSummary] = []

        if self.is_live_configured():
            try:
                base = config.S4HANA_BASE_URL.rstrip("/")
                cat = config.S4HANA_CATALOG_SERVICE.strip("/")
                url = f"{base}/{cat}/ServiceCollection?$format=json&sap-client={config.S4HANA_CLIENT}"
                resp = requests.get(
                    url,
                    headers=self._get_live_auth_headers(),
                    auth=self._live_basic_auth(),
                    timeout=20,
                )
                resp.raise_for_status()
                results = resp.json().get("d", {}).get("results", [])
                for svc in results[:50]:
                    tech = svc.get("TechnicalServiceName") or svc.get("ID") or ""
                    if not tech:
                        continue
                    views.append(CDSViewSummary(
                        model_id=tech,
                        cds_technical_name=tech,
                        space_id=f"S4HANA_{config.S4HANA_CLIENT}",
                        display_name=svc.get("Title") or tech,
                        description=svc.get("Description") or "SAP S/4HANA OData CDS Service",
                        source_type=self.source_type,
                        is_sample=False,
                        business_area="SAP S/4HANA Live",
                        connection_mode="live_s4hana_odata",
                        analytical_capabilities=["OData V2/V4 Service"],
                    ))
            except Exception as exc:
                # Fallback gracefully if live catalog lookup fails, keeping error visibility
                raise RuntimeError(f"SAP S/4HANA Catalog discovery failed: {exc}") from exc
        else:
            for stem, xml_path in self._discover_local_files().items():
                extracted = self._edmx_parser._parse_edmx(xml_path, stem, "S4HANA_LOCAL_REF")
                extracted.source_type = self.source_type
                extracted.is_sample = True
                meas_cnt = sum(1 for f in extracted.fields if (f.annotations or {}).get("Analytics.Measure") or (f.annotations or {}).get("sap:aggregation-role") == "measure")
                dim_cnt = sum(1 for f in extracted.fields if f not in [] and not ((f.annotations or {}).get("Analytics.Measure") or (f.annotations or {}).get("sap:aggregation-role") == "measure"))
                time_cnt = sum(1 for f in extracted.fields if (f.annotations or {}).get("Common.IsCalendarDate") or (f.annotations or {}).get("Common.IsCalendarYearMonth") or (f.annotations or {}).get("Common.IsFiscalQuarter"))
                area = self._infer_business_area(extracted)
                caps = self._build_capabilities(extracted)
                views.append(CDSViewSummary(
                    model_id=extracted.model_id,
                    cds_technical_name=extracted.model_id,
                    space_id=f"S4HANA_LOCAL_REF",
                    display_name=extracted.display_name,
                    description=extracted.description,
                    source_type=self.source_type,
                    is_sample=True,
                    field_count=len(extracted.fields),
                    relationship_count=len(extracted.relationships),
                    business_area=area,
                    view_type=str(extracted.model_annotations.get("VDM.viewType") or "CONSUMPTION"),
                    analytical_query=bool(extracted.model_annotations.get("Analytics.query", True)),
                    connection_mode="local_cds_reference",
                    analytical_capabilities=caps,
                    measures_count=meas_cnt,
                    dimensions_count=dim_cnt,
                    time_dimensions_count=time_cnt,
                    associations_count=len(extracted.relationships),
                ))

        if business_area and business_area.lower() != "all":
            views = [v for v in views if v.business_area.lower() == business_area.lower()]

        if search and search.strip():
            q = search.strip().lower()
            views = [
                v for v in views
                if q in v.cds_technical_name.lower()
                or q in (v.display_name or "").lower()
                or q in (v.description or "").lower()
                or q in v.business_area.lower()
            ]

        return views

    def list_models(self) -> List[ModelSummary]:
        return list(self.list_views())

    def extract_metadata(self, model_id: str, space_id: Optional[str] = None) -> ExtractedModelMetadata:
        if self.is_live_configured():
            base = config.S4HANA_BASE_URL.rstrip("/")
            url = f"{base}/sap/opu/odata/sap/{model_id}/$metadata?sap-client={config.S4HANA_CLIENT}"
            resp = requests.get(
                url,
                headers={"Accept": "application/xml"},
                auth=self._live_basic_auth(),
                timeout=20,
            )
            resp.raise_for_status()
            tmp_root = ET.fromstring(resp.text)
            # Write parsed metadata via temporary in-memory path or parse directly
            tmp_path = self.cds_dir / f"__live_{model_id}.xml"
            tmp_path.write_text(resp.text, encoding="utf-8")
            try:
                extracted = self._edmx_parser._parse_edmx(tmp_path, model_id, space_id or f"S4HANA_{config.S4HANA_CLIENT}")
            finally:
                if tmp_path.exists():
                    tmp_path.unlink()
            extracted.source_type = self.source_type
            extracted.is_sample = False
            extracted.space_id = space_id or f"S4HANA_{config.S4HANA_CLIENT}"
            return extracted

        files = self._discover_local_files()
        target = files.get(model_id.upper())
        if not target:
            raise FileNotFoundError(
                f"CDS Consumption View '{model_id}' not found. Available views: {sorted(files.keys())}"
            )
        extracted = self._edmx_parser._parse_edmx(target, model_id.upper(), space_id or "S4HANA_LOCAL_REF")
        extracted.source_type = self.source_type
        extracted.is_sample = True
        extracted.space_id = space_id or "S4HANA_LOCAL_REF"
        return extracted

    def try_fetch_ddl_source(self, model_id: str) -> tuple[bool, Optional[str], str]:
        """
        Attempt DDL source retrieval ONLY when live S/4HANA + ADT are authorized.
        Never assumes an ordinary OData endpoint exposes DDL source code.
        """
        if not self.is_live_configured():
            return (
                False,
                None,
                "DDL source unavailable in Local CDS Reference Mode: ordinary OData $metadata does not expose CDS DDL source code (requires authorized SAP S/4HANA ADT endpoint). Continuing with full OData/CDS annotations.",
            )
        if not config.S4HANA_ADT_ENABLED:
            return (
                False,
                None,
                "ADT DDL source access is disabled (S4HANA_ADT_ENABLED=false). Continuing with all accessible OData/CDS metadata annotations.",
            )
        try:
            base = config.S4HANA_BASE_URL.rstrip("/")
            url = f"{base}/sap/bc/adt/ddic/ddl/sources/{model_id.lower()}/source/main?sap-client={config.S4HANA_CLIENT}"
            resp = requests.get(
                url,
                headers={"Accept": "text/plain"},
                auth=self._live_basic_auth(),
                timeout=15,
            )
            if resp.status_code == 200 and resp.text.strip():
                return (True, resp.text, "Retrieved CDS DDL source via authorized SAP ADT interface.")
            return (
                False,
                None,
                f"ADT returned HTTP {resp.status_code}; DDL source not accessible. Continuing with extracted OData metadata.",
            )
        except Exception as exc:
            return (
                False,
                None,
                f"ADT DDL source retrieval failed ({exc}); continuing with extracted OData metadata.",
            )


class CDSMetadataExtractionService:
    """High-level extraction service combining CDS metadata, capabilities, and DDL status."""

    def __init__(self, adapter: Optional[CDSConsumptionViewAdapter] = None):
        self.adapter = adapter or CDSConsumptionViewAdapter()

    async def extract_package_live(self, model_id: str, space_id: Optional[str] = None) -> CDSExtractedPackage:
        extracted = await self.adapter.extract_metadata_live(model_id=model_id, space_id=space_id)
        return CDSExtractedPackage(
            metadata=extracted,
            cds_technical_name=extracted.model_id,
            business_area=config.SAP_SERVICE or "SAP S/4HANA Live",
            view_type=str(extracted.model_annotations.get("VDM.viewType") or "CONSUMPTION"),
            connection_mode="live_s4hana_odata",
            analytical_capabilities=self.adapter._build_capabilities(extracted),
            ddl_source_available=False,
            ddl_source=None,
            ddl_source_limitation="Retrieved via live SAP OData $metadata.",
        )

    def extract_package(self, model_id: str, space_id: Optional[str] = None) -> CDSExtractedPackage:
        extracted = self.adapter.extract_metadata(model_id=model_id, space_id=space_id)
        ddl_ok, ddl_src, ddl_note = self.adapter.try_fetch_ddl_source(model_id=model_id)
        return CDSExtractedPackage(
            metadata=extracted,
            cds_technical_name=extracted.model_id,
            business_area=self.adapter._infer_business_area(extracted),
            view_type=str(extracted.model_annotations.get("VDM.viewType") or "CONSUMPTION"),
            connection_mode="live_s4hana_odata" if not extracted.is_sample else "local_cds_reference",
            analytical_capabilities=self.adapter._build_capabilities(extracted),
            ddl_source_available=ddl_ok,
            ddl_source=ddl_src,
            ddl_source_limitation=ddl_note,
        )


# Backward-compatible alias
S4HanaCdsAdapter = CDSConsumptionViewAdapter
