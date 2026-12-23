"""
Async SAP ADT (ABAP Development Tools) client for CDS DDL metadata and data preview.

Uses Python stdlib xml.etree.ElementTree (no lxml required) and httpx with a
persistent httpx.Cookies() session for CSRF token + data preview calls.
"""

from __future__ import annotations

import datetime
import logging
import re
import ssl
import time
import xml.etree.ElementTree as ET
from typing import Any, Dict, List, Optional, Tuple

import httpx

import config

logger = logging.getLogger("sap_adt_client")


class SAPADTError(Exception):
    """Structured error raised on SAP ADT HTTP, SSL, or connection failures."""

    def __init__(self, status_code: int, detail: str, url: str = ""):
        self.status_code = status_code
        self.detail = detail
        self.url = url
        super().__init__(detail)


def _get_attr(elem: ET.Element, local_key: str, default: str = "") -> str:
    """Namespace-aware attribute lookup on an XML Element."""
    for k, v in elem.attrib.items():
        if k == local_key or k.endswith("}" + local_key):
            return v
    return default


def _local_tag(elem: ET.Element) -> str:
    """Return the local XML tag name without namespace URI."""
    tag = elem.tag
    if "}" in tag:
        return tag.split("}", 1)[1]
    return tag


def _parse_adt_properties_xml(xml_bytes: bytes) -> Dict[str, Optional[str]]:
    """Extract description, package, responsible, and changedOn from ADT object XML."""
    result: Dict[str, Optional[str]] = {
        "description": None,
        "package": None,
        "responsible": None,
        "changedOn": None,
    }
    if not xml_bytes:
        return result
    try:
        root = ET.fromstring(xml_bytes)
    except ET.ParseError:
        return result

    desc = _get_attr(root, "description")
    resp = _get_attr(root, "responsible")
    changed = _get_attr(root, "changedAt") or _get_attr(root, "changedOn")

    result["description"] = desc or None
    result["responsible"] = resp or None
    result["changedOn"] = changed or None

    for elem in root.iter():
        if _local_tag(elem) == "packageRef":
            pkg_name = _get_attr(elem, "name")
            if pkg_name:
                result["package"] = pkg_name
                break

    return result


def _parse_adt_datapreview_xml(xml_bytes: bytes, url: str = "", max_rows: int = 20) -> Dict[str, Any]:
    """
    Parse SAP ADT DataPreview XML (application/vnd.sap.adt.datapreview.table.v1+xml)
    into { url, totalRows, rowCount, columns, rows } using namespace-aware attribute lookup.
    """
    try:
        root = ET.fromstring(xml_bytes)
    except ET.ParseError as exc:
        raise SAPADTError(
            status_code=502,
            detail=f"Failed to parse SAP ADT DataPreview XML: {exc}",
            url=url,
        ) from exc

    total_rows: Optional[int] = None
    columns: List[Dict[str, str]] = []
    col_data_lists: List[List[str]] = []

    for elem in root.iter():
        tag = _local_tag(elem)
        if tag == "totalRows" and elem.text is not None:
            try:
                total_rows = int(elem.text.strip())
            except ValueError:
                pass
        elif tag == "columns":
            col_name = ""
            col_desc = ""
            col_type = ""
            values: List[str] = []

            for child in elem:
                ctag = _local_tag(child)
                if ctag == "metadata":
                    col_name = _get_attr(child, "name") or _get_attr(child, "colName")
                    col_desc = _get_attr(child, "description") or col_name
                    col_type = _get_attr(child, "type")
                elif ctag == "dataSet":
                    for data_elem in child:
                        if _local_tag(data_elem) == "data":
                            values.append(data_elem.text if data_elem.text is not None else "")

            if col_name:
                columns.append(
                    {
                        "name": col_name,
                        "description": col_desc,
                        "type": col_type,
                    }
                )
                col_data_lists.append(values)

    num_rows = min(max((len(v) for v in col_data_lists), default=0), max_rows)
    rows: List[Dict[str, str]] = []
    for i in range(num_rows):
        row: Dict[str, str] = {}
        for col_idx, col_meta in enumerate(columns):
            vals = col_data_lists[col_idx]
            row[col_meta["name"]] = vals[i] if i < len(vals) else ""
        rows.append(row)

    rows = rows[:max_rows]
    if total_rows is None:
        total_rows = len(rows)

    return {
        "url": url,
        "totalRows": total_rows,
        "rowCount": len(rows),
        "columns": columns,
        "rows": rows,
    }


def _format_abap_param_value(value: Any, param_type: str = "") -> str:
    """Format a parameter value for ABAP SQL CDS view invocation."""
    s = "" if value is None else str(value).strip()
    t = (param_type or "").lower()
    if ("dats" in t or "date" in t) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", s):
        s = s.replace("-", "")
    return s.replace("'", "''")


def build_freestyle_sql(
    view_name: str,
    params: Optional[Dict[str, Any]] = None,
    param_types: Optional[Dict[str, str]] = None,
) -> str:
    """
    Build ABAP SQL for ADT freestyle data preview.
    Note: ABAP SQL requires spaces inside parentheses for parameterized CDS views:
    SELECT * FROM <VIEW>( p1 = 'v1', p2 = 'v2' )
    """
    upper_view = view_name.strip().upper()
    if not params:
        return f"SELECT * FROM {upper_view}"

    type_map = {k.lower(): v for k, v in (param_types or {}).items()}
    assignments: List[str] = []
    for key, val in params.items():
        if val is None or str(val).strip() == "":
            continue
        p_type = type_map.get(key.lower(), "")
        formatted = _format_abap_param_value(val, p_type)
        assignments.append(f"{key} = '{formatted}'")

    if not assignments:
        return f"SELECT * FROM {upper_view}"
    return f"SELECT * FROM {upper_view}( {', '.join(assignments)} )"


def resolve_default_cds_params(
    parameters: List[Dict[str, Any]],
    user_params: Optional[Dict[str, Any]] = None,
) -> Tuple[Dict[str, Any], Dict[str, str]]:
    """
    Merge user-supplied CDS parameters with sensible defaults for @Environment.systemField,
    @Consumption.defaultValue, and common year/date/language parameters.
    Returns (resolved_params, param_types).
    """
    today = datetime.date.today()
    resolved: Dict[str, Any] = dict(user_params or {})
    param_types: Dict[str, str] = {}
    existing_lower = {k.lower(): v for k, v in resolved.items() if v is not None and str(v).strip() != ""}

    for p in parameters or []:
        name = p.get("name")
        if not name:
            continue
        p_type = p.get("type") or ""
        param_types[name] = p_type
        if name.lower() in existing_lower:
            continue

        default_val = p.get("defaultValue")
        if default_val is not None and str(default_val).strip() != "":
            resolved[name] = str(default_val).strip().strip("'")
            continue

        sys_field = str(p.get("systemField") or "").upper()
        if "SYSTEM_DATE" in sys_field:
            resolved[name] = today.strftime("%Y%m%d")
            continue
        if "SYSTEM_LANGUAGE" in sys_field:
            resolved[name] = "E"
            continue
        if "SYSTEM_USER" in sys_field and config.SAP_USER:
            resolved[name] = config.SAP_USER.upper()
            continue

        low_name = name.lower()
        low_type = p_type.lower()
        if "year" in low_name or "gjahr" in low_type:
            resolved[name] = str(today.year)
        elif "month" in low_name or "monat" in low_type:
            resolved[name] = f"{today.month:02d}"
        elif "quarter" in low_name:
            resolved[name] = str((today.month - 1) // 3 + 1)
        elif "date" in low_name or "dats" in low_type:
            resolved[name] = today.strftime("%Y%m%d")
        elif "lang" in low_name or "spras" in low_type:
            resolved[name] = "E"
        elif "curr" in low_name or "waers" in low_type:
            resolved[name] = "USD"
        elif "exchange" in low_name or "kurst" in low_type:
            resolved[name] = "M"
        elif "company" in low_name or "bukrs" in low_type:
            resolved[name] = "1000"
        elif "numc" in low_type:
            m_len = re.search(r"numc\s*\(\s*(\d+)\s*\)", low_type)
            n = int(m_len.group(1)) if m_len else 2
            resolved[name] = "01".rjust(n, "0")[-n:] if n >= 2 else "1"

    return resolved, param_types


class SAPADTClient:
    """Async SAP ADT client with persistent httpx.AsyncClient + Cookies session and short TTL caches."""

    def __init__(self) -> None:
        self._cookies = httpx.Cookies()
        self._client: Optional[httpx.AsyncClient] = None
        self._csrf_token: Optional[str] = None
        self._ddl_cache: Dict[str, Tuple[float, str, str]] = {}
        self._props_cache: Dict[str, Tuple[float, Dict[str, Optional[str]]]] = {}

    def _get_client(self) -> httpx.AsyncClient:
        if self._client is None or self._client.is_closed:
            self._client = httpx.AsyncClient(
                verify=config.VERIFY_SSL,
                timeout=60.0,
                cookies=self._cookies,
                limits=httpx.Limits(max_keepalive_connections=10, max_connections=20),
            )
        return self._client

    def _validate_config(self) -> None:
        missing = []
        if not config.SAP_BASE_URL and not config.SAP_HOST:
            missing.append("SAP_HOST (or SAP_BASE_URL)")
        if not config.SAP_BEARER_TOKEN and not (config.SAP_USER and config.SAP_PASSWORD):
            missing.append("SAP_USER/SAP_PASSWORD (or SAP_BEARER_TOKEN)")
        if missing:
            raise SAPADTError(
                status_code=503,
                detail=f"SAP ADT connection is not configured. Missing .env settings: {', '.join(missing)}.",
                url="",
            )

    def get_base_url(self) -> str:
        """Return SAP_BASE_URL if set, else https://<SAP_HOST>:<SAP_PORT>."""
        self._validate_config()
        if config.SAP_BASE_URL:
            return config.SAP_BASE_URL.rstrip("/")
        host = config.SAP_HOST.replace("https://", "").replace("http://", "").strip("/")
        port = config.SAP_PORT or "443"
        return f"https://{host}:{port}"

    def get_sap_client(self) -> str:
        return config.SAP_CLIENT or "100"

    def get_ddl_source_url(self, view_name: str) -> str:
        """Build GET URL for CDS DDL source."""
        base_url = self.get_base_url()
        lower_name = view_name.strip().lower()
        path_template = config.ADT_DDL_SOURCE_PATH or "/sap/bc/adt/ddic/ddl/sources/{name}/source/main"
        path = path_template.format(name=lower_name)
        if not path.startswith("/"):
            path = "/" + path
        return f"{base_url}{path}?sap-client={self.get_sap_client()}"

    def get_object_properties_url(self, view_name: str) -> str:
        """Build GET URL for ADT DDL object properties XML."""
        base_url = self.get_base_url()
        lower_name = view_name.strip().lower()
        return f"{base_url}/sap/bc/adt/ddic/ddl/sources/{lower_name}?sap-client={self.get_sap_client()}"

    def _build_headers(self, accept: str, extra: Optional[Dict[str, str]] = None) -> Dict[str, str]:
        headers: Dict[str, str] = {
            "Accept": accept,
            "sap-client": self.get_sap_client(),
        }
        if config.SAP_BEARER_TOKEN:
            headers["Authorization"] = f"Bearer {config.SAP_BEARER_TOKEN}"
        if extra:
            headers.update(extra)
        return headers

    def _build_auth(self) -> Optional[httpx.BasicAuth]:
        if config.SAP_BEARER_TOKEN:
            return None
        if config.SAP_USER and config.SAP_PASSWORD:
            return httpx.BasicAuth(config.SAP_USER, config.SAP_PASSWORD)
        return None

    async def _request(
        self,
        method: str,
        url: str,
        accept: str,
        extra_headers: Optional[Dict[str, str]] = None,
        content: Optional[bytes | str] = None,
    ) -> httpx.Response:
        headers = self._build_headers(accept, extra=extra_headers)
        auth = self._build_auth()
        try:
            client = self._get_client()
            response = await client.request(
                method=method,
                url=url,
                headers=headers,
                auth=auth,
                content=content,
            )
            self._cookies.update(response.cookies)
        except httpx.ConnectError as exc:
            msg = str(exc)
            ssl_hint = (
                " If using a self-signed dev certificate, set VERIFY_SSL=false in .env."
                if ("SSL" in msg.upper() or "CERTIFICATE" in msg.upper() or isinstance(exc.__cause__, ssl.SSLError))
                else ""
            )
            logger.error("SAP ADT %s failed (ConnectError) url=%s error=%s", method, url, msg)
            raise SAPADTError(
                status_code=502,
                detail=f"Unable to connect to SAP ADT at {url}: {msg}.{ssl_hint}",
                url=url,
            ) from exc
        except httpx.TimeoutException as exc:
            logger.error("SAP ADT %s timed out url=%s", method, url)
            raise SAPADTError(
                status_code=504,
                detail=f"SAP ADT request timed out after 60s at {url}.",
                url=url,
            ) from exc
        except httpx.RequestError as exc:
            msg = str(exc)
            ssl_hint = (
                " Hint: set VERIFY_SSL=false in .env for self-signed dev certificates."
                if ("SSL" in msg.upper() or "CERTIFICATE" in msg.upper())
                else ""
            )
            logger.error("SAP ADT %s request error url=%s error=%s", method, url, msg)
            raise SAPADTError(
                status_code=502,
                detail=f"SAP ADT network/SSL error at {url}: {msg}.{ssl_hint}",
                url=url,
            ) from exc

        logger.info("SAP ADT %s %s -> HTTP %s", method, url, response.status_code)
        return response

    def _raise_for_status(self, response: httpx.Response, url: str, context: str = "ADT object") -> None:
        if response.status_code == 401:
            raise SAPADTError(
                status_code=401,
                detail=f"Bad SAP credentials (HTTP 401) for {url}. Check SAP_USER / SAP_PASSWORD.",
                url=url,
            )
        if response.status_code == 403:
            raise SAPADTError(
                status_code=403,
                detail=f"No SAP ADT authorization (HTTP 403) for {url}. Verify S_ADT_RES / S_DEVELOP authorizations.",
                url=url,
            )
        if response.status_code == 404:
            raise SAPADTError(
                status_code=404,
                detail=f"{context} not found (HTTP 404) at {url}.",
                url=url,
            )
        if response.status_code >= 400:
            raw_text = (response.text or "").strip()
            clean_msg = ""
            if raw_text.startswith("<"):
                try:
                    err_root = ET.fromstring(raw_text)
                    for el in err_root.iter():
                        if _local_tag(el) in ("localizedMessage", "message") and el.text and el.text.strip():
                            clean_msg = el.text.strip()
                            break
                except ET.ParseError:
                    pass
            detail_msg = clean_msg or (raw_text[:600] if raw_text else "Unknown error")
            raise SAPADTError(
                status_code=response.status_code,
                detail=detail_msg,
                url=url,
            )

    async def fetch_ddl_source(self, view_name: str) -> Tuple[str, str]:
        """Fetch raw CDS DDL source text (with 120s cache) and return (ddl_text, url)."""
        key = view_name.strip().upper()
        now = time.monotonic()
        cached = self._ddl_cache.get(key)
        if cached and (now - cached[0]) < 120.0:
            return cached[1], cached[2]
        url = self.get_ddl_source_url(view_name)
        response = await self._request("GET", url, accept="text/plain")
        self._raise_for_status(response, url, context=f"CDS DDL source '{view_name}'")
        self._ddl_cache[key] = (now, response.text, url)
        return response.text, url

    async def search_cds_views(self, query: str = "*", max_results: int = 50) -> List[Dict[str, str]]:
        """Search CDS DDL sources (DDLS/DF) via SAP ADT Repository Information System."""
        base_url = self.get_base_url()
        sap_client = self.get_sap_client()
        q = (query or "").strip()
        if not q:
            q = "*"
        elif "*" not in q:
            q = f"*{q}*"
        url = (
            f"{base_url}/sap/bc/adt/repository/informationsystem/search"
            f"?operation=quickSearch&query={q}&objectType=DDLS/DF&maxResults={max_results}&sap-client={sap_client}"
        )
        response = await self._request("GET", url, accept="application/xml")
        self._raise_for_status(response, url, context="ADT CDS view search")
        try:
            root = ET.fromstring(response.content)
        except ET.ParseError as exc:
            raise SAPADTError(
                status_code=502,
                detail=f"Failed to parse ADT search XML at {url}: {exc}",
                url=url,
            ) from exc

        results: List[Dict[str, str]] = []
        seen = set()
        for elem in root.iter():
            if _local_tag(elem) == "objectReference":
                name = (_get_attr(elem, "name") or "").strip().upper()
                if not name or name in seen:
                    continue
                seen.add(name)
                results.append(
                    {
                        "name": name,
                        "description": _get_attr(elem, "description") or name,
                        "package": _get_attr(elem, "packageName") or "",
                        "type": _get_attr(elem, "type") or "DDLS/DF",
                    }
                )
        return results

    async def fetch_object_properties(self, view_name: str) -> Dict[str, Optional[str]]:
        """Fetch optional ADT object properties XML (description, package, responsible, changedOn)."""
        url = self.get_object_properties_url(view_name)
        try:
            response = await self._request("GET", url, accept="application/xml")
            if response.status_code >= 400:
                return {"description": None, "package": None, "responsible": None, "changedOn": None}
            return _parse_adt_properties_xml(response.content)
        except SAPADTError:
            return {"description": None, "package": None, "responsible": None, "changedOn": None}

    async def fetch_csrf_token(self, view_name: str) -> str:
        """
        Fetch x-csrf-token using the DDL source URL, falling back to /sap/bc/adt/core/discovery.
        Uses the shared httpx.Cookies() session.
        """
        base_url = self.get_base_url()
        client_param = self.get_sap_client()
        candidates = [
            self.get_ddl_source_url(view_name),
            f"{base_url}/sap/bc/adt/core/discovery?sap-client={client_param}",
        ]
        last_exc: Optional[SAPADTError] = None
        for url in candidates:
            try:
                resp = await self._request(
                    "GET",
                    url,
                    accept="application/xml, text/plain",
                    extra_headers={"x-csrf-token": "Fetch"},
                )
                if resp.status_code in (401, 403):
                    self._raise_for_status(resp, url, context="CSRF token")
                token = resp.headers.get("x-csrf-token") or resp.headers.get("X-CSRF-Token")
                if token and token.lower() != "required":
                    return token
            except SAPADTError as exc:
                last_exc = exc
                if exc.status_code in (401, 403):
                    raise
        if last_exc is not None:
            raise last_exc
        return ""

    async def fetch_data_preview(
        self,
        view_name: str,
        top: int = 20,
        params: Optional[Dict[str, Any]] = None,
        param_types: Optional[Dict[str, str]] = None,
    ) -> Dict[str, Any]:
        """
        Fetch up to 20 rows of live data via SAP ADT DataPreview.
        - Parameterized views -> POST /sap/bc/adt/datapreview/freestyle
        - Non-parameterized views -> POST /sap/bc/adt/datapreview/ddic (with GET on 405
          and freestyle fallback on 400/404/405/415/500 or 0 rows).
        """
        row_count = min(max(1, int(top)), 20)
        base_url = self.get_base_url()
        sap_client = self.get_sap_client()
        upper_view = view_name.strip().upper()
        csrf_token = await self.fetch_csrf_token(view_name)

        accept_dp = "application/vnd.sap.adt.datapreview.table.v1+xml, application/xml"
        freestyle_url = f"{base_url}/sap/bc/adt/datapreview/freestyle?rowCount={row_count}&sap-client={sap_client}"

        has_params = bool(params and any(v is not None and str(v).strip() != "" for v in params.values()))

        if has_params:
            sql = build_freestyle_sql(upper_view, params=params, param_types=param_types)
            resp = await self._request(
                "POST",
                freestyle_url,
                accept=accept_dp,
                extra_headers={
                    "Content-Type": "text/plain",
                    "x-csrf-token": csrf_token,
                },
                content=sql.encode("utf-8"),
            )
            self._raise_for_status(resp, freestyle_url, context=f"Data preview for '{upper_view}'")
            return _parse_adt_datapreview_xml(resp.content, url=freestyle_url, max_rows=row_count)

        # Non-parameterized view: try /ddic first
        ddic_url = (
            f"{base_url}/sap/bc/adt/datapreview/ddic"
            f"?rowCount={row_count}&ddicEntityName={upper_view}&sap-client={sap_client}"
        )
        ddic_resp = await self._request(
            "POST",
            ddic_url,
            accept=accept_dp,
            extra_headers={"x-csrf-token": csrf_token},
        )
        if ddic_resp.status_code == 405:
            ddic_resp = await self._request("GET", ddic_url, accept=accept_dp)

        if ddic_resp.status_code in (400, 404, 405, 415, 500):
            sql = build_freestyle_sql(upper_view)
            fs_resp = await self._request(
                "POST",
                freestyle_url,
                accept=accept_dp,
                extra_headers={
                    "Content-Type": "text/plain",
                    "x-csrf-token": csrf_token,
                },
                content=sql.encode("utf-8"),
            )
            self._raise_for_status(fs_resp, freestyle_url, context=f"Data preview for '{upper_view}'")
            return _parse_adt_datapreview_xml(fs_resp.content, url=freestyle_url, max_rows=row_count)

        self._raise_for_status(ddic_resp, ddic_url, context=f"Data preview for '{upper_view}'")
        parsed = _parse_adt_datapreview_xml(ddic_resp.content, url=ddic_url, max_rows=row_count)
        if parsed["rowCount"] == 0:
            sql = build_freestyle_sql(upper_view)
            fs_resp = await self._request(
                "POST",
                freestyle_url,
                accept=accept_dp,
                extra_headers={
                    "Content-Type": "text/plain",
                    "x-csrf-token": csrf_token,
                },
                content=sql.encode("utf-8"),
            )
            if fs_resp.status_code < 400:
                fs_parsed = _parse_adt_datapreview_xml(fs_resp.content, url=freestyle_url, max_rows=row_count)
                if fs_parsed["rowCount"] > 0:
                    return fs_parsed
        return parsed


sap_adt_client = SAPADTClient()
