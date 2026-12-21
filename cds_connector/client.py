"""
Async SAP S/4HANA CDS OData V2 client using httpx.

Handles:
- Configuration from .env via config.py (no hardcoded URLs or credentials)
- In-memory $metadata caching (TTL = 300s) guarded by asyncio.Lock
- GET-only requests with Basic Auth or Bearer token + sap-client header
- Clear HTTP & SSL error mapping (never logging SAP_PASSWORD)
"""

from __future__ import annotations

import asyncio
import logging
import ssl
import time
from typing import Any, Dict, Optional

import httpx

import config

logger = logging.getLogger("sap_cds_client")

METADATA_CACHE_TTL_SECONDS = 300


class SAPODataError(Exception):
    """Structured error raised on SAP OData HTTP, SSL, or connection failures."""

    def __init__(self, status_code: int, detail: str, url: str = ""):
        self.status_code = status_code
        self.detail = detail
        self.url = url
        super().__init__(detail)


def _extract_sap_error_message(response: httpx.Response) -> str:
    """Extract SAP OData V2 error.message.value from JSON (or fallback to XML/text)."""
    try:
        payload = response.json()
        if isinstance(payload, dict):
            err = payload.get("error")
            if isinstance(err, dict):
                msg = err.get("message")
                if isinstance(msg, dict) and msg.get("value"):
                    return str(msg["value"])
                if isinstance(msg, str) and msg:
                    return msg
                if err.get("code"):
                    return f"{err.get('code')}: {err}"
    except Exception:
        pass
    text = (response.text or "").strip()
    return text[:600] if text else f"HTTP {response.status_code} from SAP OData service."


class SAPCDSClient:
    """Async SAP CDS OData V2 client with 5-minute $metadata cache."""

    def __init__(self, cache_ttl: int = METADATA_CACHE_TTL_SECONDS):
        self.cache_ttl = cache_ttl
        self._metadata_lock = asyncio.Lock()
        self._cached_xml: Optional[bytes] = None
        self._cached_at: Optional[float] = None
        self._cached_url: Optional[str] = None

    def _validate_config(self) -> None:
        missing = []
        if not config.SAP_HOST:
            missing.append("SAP_HOST")
        if not config.SAP_SERVICE:
            missing.append("SAP_SERVICE")
        if not config.SAP_BEARER_TOKEN and not (config.SAP_USER and config.SAP_PASSWORD):
            missing.append("SAP_USER/SAP_PASSWORD (or SAP_BEARER_TOKEN)")
        if missing:
            raise SAPODataError(
                status_code=503,
                detail=f"SAP CDS connection is not configured. Missing .env settings: {', '.join(missing)}.",
                url="",
            )

    def get_service_root(self) -> str:
        """Build https://<SAP_HOST>:<SAP_PORT>/sap/opu/odata/sap/<SAP_SERVICE>."""
        self._validate_config()
        host = config.SAP_HOST.replace("https://", "").replace("http://", "").strip("/")
        port = config.SAP_PORT or "443"
        service = config.SAP_SERVICE.strip("/")
        return f"https://{host}:{port}/sap/opu/odata/sap/{service}"

    def get_metadata_url(self) -> str:
        """Build <service root>/$metadata?sap-client=<SAP_CLIENT>."""
        client = config.SAP_CLIENT or "100"
        return f"{self.get_service_root()}/$metadata?sap-client={client}"

    def get_cache_status(self) -> Dict[str, Any]:
        """Return current $metadata cache status without exposing credentials."""
        if self._cached_xml is None or self._cached_at is None:
            return {
                "cached": False,
                "age_seconds": None,
                "ttl_seconds": self.cache_ttl,
                "expires_in_seconds": None,
            }
        age = max(0.0, time.monotonic() - self._cached_at)
        remaining = max(0.0, self.cache_ttl - age)
        return {
            "cached": remaining > 0,
            "age_seconds": round(age, 2),
            "ttl_seconds": self.cache_ttl,
            "expires_in_seconds": round(remaining, 2),
        }

    def _build_headers(self, accept: str) -> Dict[str, str]:
        headers = {
            "Accept": accept,
            "sap-client": config.SAP_CLIENT or "100",
        }
        if config.SAP_BEARER_TOKEN:
            headers["Authorization"] = f"Bearer {config.SAP_BEARER_TOKEN}"
        return headers

    def _build_auth(self) -> Optional[httpx.BasicAuth]:
        if config.SAP_BEARER_TOKEN:
            return None
        if config.SAP_USER and config.SAP_PASSWORD:
            return httpx.BasicAuth(config.SAP_USER, config.SAP_PASSWORD)
        return None

    async def _get(self, url: str, accept: str) -> httpx.Response:
        """Execute an async GET request with error mapping and safe logging."""
        headers = self._build_headers(accept)
        auth = self._build_auth()
        try:
            async with httpx.AsyncClient(verify=config.VERIFY_SSL, timeout=60.0) as client:
                response = await client.get(url, headers=headers, auth=auth)
        except httpx.ConnectError as exc:
            msg = str(exc)
            ssl_hint = (
                " If using a self-signed dev certificate, set VERIFY_SSL=false in .env."
                if ("SSL" in msg.upper() or "CERTIFICATE" in msg.upper() or isinstance(exc.__cause__, ssl.SSLError))
                else ""
            )
            logger.error("SAP OData GET failed (ConnectError) url=%s error=%s", url, msg)
            raise SAPODataError(
                status_code=502,
                detail=f"Unable to connect to SAP OData service: {msg}.{ssl_hint}",
                url=url,
            ) from exc
        except httpx.TimeoutException as exc:
            logger.error("SAP OData GET timed out url=%s", url)
            raise SAPODataError(
                status_code=504,
                detail=f"SAP OData request timed out after 60s.",
                url=url,
            ) from exc
        except httpx.RequestError as exc:
            msg = str(exc)
            ssl_hint = (
                " Hint: set VERIFY_SSL=false in .env for self-signed dev certificates."
                if ("SSL" in msg.upper() or "CERTIFICATE" in msg.upper())
                else ""
            )
            logger.error("SAP OData GET request error url=%s error=%s", url, msg)
            raise SAPODataError(
                status_code=502,
                detail=f"SAP OData network/SSL error: {msg}.{ssl_hint}",
                url=url,
            ) from exc

        logger.info("SAP OData GET %s -> HTTP %s", url, response.status_code)

        if response.status_code == 401:
            raise SAPODataError(
                status_code=401,
                detail="Invalid SAP credentials (HTTP 401). Check SAP_USER / SAP_PASSWORD or SAP_BEARER_TOKEN.",
                url=url,
            )
        if response.status_code == 403:
            raise SAPODataError(
                status_code=403,
                detail="Not authorized, or service not activated in /IWFND/MAINT_SERVICE (HTTP 403).",
                url=url,
            )
        if response.status_code == 404:
            raise SAPODataError(
                status_code=404,
                detail="Service not published (HTTP 404). Verify SAP_SERVICE and /IWFND/MAINT_SERVICE.",
                url=url,
            )
        if response.status_code >= 400:
            sap_msg = _extract_sap_error_message(response)
            raise SAPODataError(
                status_code=response.status_code,
                detail=sap_msg,
                url=url,
            )

        return response

    async def get_metadata_xml(self, refresh: bool = False) -> bytes:
        """Fetch $metadata XML once and cache in memory for 300s."""
        async with self._metadata_lock:
            now = time.monotonic()
            if (
                not refresh
                and self._cached_xml is not None
                and self._cached_at is not None
                and (now - self._cached_at) < self.cache_ttl
            ):
                return self._cached_xml

            url = self.get_metadata_url()
            response = await self._get(url, accept="application/xml")
            self._cached_xml = response.content
            self._cached_at = time.monotonic()
            self._cached_url = url
            return self._cached_xml

    async def get_json(self, url: str) -> Dict[str, Any]:
        """Execute a GET request expecting OData JSON."""
        response = await self._get(url, accept="application/json")
        try:
            return response.json()
        except Exception as exc:
            raise SAPODataError(
                status_code=502,
                detail=f"SAP OData returned non-JSON response: {response.text[:300]}",
                url=url,
            ) from exc


sap_cds_client = SAPCDSClient()
