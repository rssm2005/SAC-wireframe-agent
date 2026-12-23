"""
Generates declarative SAC payloads.
"""

from __future__ import annotations
import json
import re
from pathlib import Path
from typing import Dict, Any, List, Optional
from utils.models import ChartRecommendation


def is_unsuitable_title(title: Optional[str]) -> bool:
    if not title or not str(title).strip():
        return True
    t = str(title).strip().lower()
    return (
        "executive story" in t
        or "executive dashboard:" in t
        or ":" in str(title)
        or "/" in str(title)
        or "\\" in str(title)
        or t.startswith("zfi_")
        or t.startswith("am_")
        or t.startswith("cds_")
    )


def _heuristic_business_story_title(clean_model: str, combined_upper: str) -> str:
    """Derive a clean single- or multi-domain business story title from context keywords."""
    domains: List[str] = []
    if any(k in combined_upper for k in ("SALES", "SALESORDER", "SALES ORDER", "SOLDTOPARTY", "NETAMOUNT", "CUSTOMER")):
        domains.append("Sales")
    if any(k in combined_upper for k in ("PURCHASE", "PROCURE", "PURCHASEORDER", "SUPPLIER", "SPEND", "VENDOR")):
        domains.append("Procurement")
    if any(k in combined_upper for k in ("FINANC", "PROFITCENTER", "PROFIT CENTER", "COSTCENTER", "COST CENTER", "COMPANYCODE", "COMPANY CODE", "GL ", "ACCOUNTING", "POSTINGDATE")):
        domains.append("Finance")
    if any(k in combined_upper for k in ("DELIVER", "SHIPPING", "FULFILL")):
        domains.append("Fulfillment")
    if any(k in combined_upper for k in ("INVENTOR", "WAREHOUSE", "STOCK")):
        domains.append("Inventory")

    if len(domains) >= 3:
        return f"{domains[0]}, {domains[1]} & {domains[2]} Dashboard"
    if len(domains) == 2:
        return f"{domains[0]} & {domains[1]} Analytics Dashboard"

    if "DSO" in combined_upper or "DAYS SALES" in combined_upper or "OUTSTANDING" in combined_upper:
        return "Days Sales Outstanding Dashboard"
    if "BILLING" in combined_upper or "INVOICE" in combined_upper:
        return "Billing & Invoicing Analytics"
    if domains == ["Sales"]:
        if "REVENUE" in combined_upper or "GROSS" in combined_upper or "NETREVENUE" in combined_upper:
            return "Customer Revenue Analysis Dashboard"
        return "Sales Order Performance Dashboard"
    if domains == ["Procurement"]:
        return "Procurement & Supplier Overview"
    if domains == ["Finance"]:
        return "Financial Performance Dashboard"
    if domains == ["Fulfillment"]:
        return "Delivery & Fulfillment Analytics"
    if domains == ["Inventory"]:
        return "Inventory & Stock Overview"

    clean_name = re.sub(r"^(ZFI_|AM_|CDS_|ZV_|I_|C_)+", "", clean_model, flags=re.IGNORECASE)
    clean_name = clean_name.replace("_", " ").strip()
    words = [w.capitalize() if not w.isupper() else w for w in clean_name.split()]
    title = " ".join(words)
    if title and not title.lower().endswith(("dashboard", "analytics", "overview")):
        title += " Dashboard"
    title = re.sub(r'[:/\\*?"<>|]', " ", title).strip()
    return re.sub(r"\s+", " ", title) or "Executive Dashboard"


def generate_sac_story_title(
    target_model: str,
    prompt: str = "",
    domain: str = "",
    measures: Optional[List[Any]] = None,
    dimensions: Optional[List[Any]] = None,
    entities: Optional[List[Any]] = None,
) -> str:
    """
    Generate a concise, multi-domain business SAC Story Title (never technical prefixes or colons).
    Uses Gemini when configured, falling back deterministically to semantic multi-domain heuristics.
    """
    clean_model = str(target_model or "").strip()
    meas = list(measures or [])
    dims = list(dimensions or [])
    ents = list(entities or [])

    try:
        from clients.llm_client import _call_gemini
        import config as sac_cfg

        if getattr(sac_cfg, "GEMINI_API_KEY", None):
            sys_prompt = (
                "You are an expert SAP Analytics Cloud (SAC) Solution Architect. "
                "Generate ONE crisp, executive Business Story Title (2 to 6 words) reflecting ALL key business domains in scope. "
                "STRICT RULES:\n"
                "1. NEVER include technical prefixes ('ZFI_', 'AM_', 'CDS_'), 'Executive Story:', colons ':', or slashes '/'.\n"
                "2. Output ONLY the clean title with no quotes, markdown, or extra commentary."
            )
            user_msg = (
                f"Analytical Model: {clean_model}\n"
                f"Domain: {domain}\n"
                f"Entities: {', '.join(map(str, ents[:8]))}\n"
                f"Measures: {', '.join(map(str, meas[:8]))}\n"
                f"Dimensions: {', '.join(map(str, dims[:8]))}\n"
                f"Context:\n{str(prompt or '')[:2000]}"
            )
            for m_name in ("gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-1.5-flash"):
                try:
                    raw = _call_gemini(model=m_name, system_prompt=sys_prompt, user_prompt=user_msg)
                    if raw:
                        cand = (
                            raw.strip()
                            .strip('"\'`')
                            .replace("Executive Story:", "")
                            .replace("Executive Story", "")
                            .strip()
                        )
                        cand = re.sub(r'[:/\\*?"<>|]', " ", cand).strip()
                        cand = re.sub(r"\s+", " ", cand)
                        if 4 <= len(cand) <= 64 and not cand.startswith("{") and not is_unsuitable_title(cand):
                            return cand
                except Exception:
                    pass
    except Exception:
        pass

    combined = " ".join([
        clean_model,
        str(prompt or ""),
        str(domain or ""),
        " ".join(map(str, ents)),
        " ".join(map(str, meas)),
        " ".join(map(str, dims)),
    ]).upper()
    return _heuristic_business_story_title(clean_model, combined)


def build_widget_payload(widget_id: str, rec: ChartRecommendation, style: Dict[str, Any], model_id: str) -> Dict[str, Any]:
    widget = {
        "id": widget_id,
        "type": rec.chart_type,
        "dataSource": {
            "modelId": model_id,
        },
        "bindings": rec.binding,
        "style": style,
    }
    custom_title = str(getattr(rec, "custom_title", None) or "").strip()
    if custom_title:
        widget["custom_title"] = custom_title
    return widget


CANVAS = {"coordinateSystem": "canvas_px_v1", "width": 1600, "height": 900}


def _humanize_field(name: Any) -> str:
    text = str(name or "").strip()
    if not text:
        return ""
    text = re.sub(r"^(I_|C_|Z_|AM_|CDS_|ZV_)+", "", text, flags=re.IGNORECASE)
    text = text.replace("_", " ")
    text = re.sub(r"([a-z0-9])([A-Z])", r"\1 \2", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text.title() if text.isupper() else text


def _chart_title(item: Dict[str, Any]) -> str:
    if item.get("custom_title"):
        return str(item["custom_title"]).strip()
    chart_type = item.get("type", item.get("chart_type", ""))
    binding = item.get("bindings", item.get("binding", {})) or {}
    measures = [_humanize_field(m) for m in (binding.get("measures", []) or []) if str(m).strip()]
    dimensions = [_humanize_field(d) for d in (binding.get("dimensions", []) or []) if str(d).strip()]

    def format_list(values: List[str]) -> str:
        if len(values) < 3:
            return " & ".join(values)
        return f"{', '.join(values[:-1])} & {values[-1]}"

    if chart_type == "table":
        if dimensions:
            return f"{format_list(dimensions[:2])} Details"
        if measures:
            return f"{format_list(measures[:2])} Summary Table"
        return "Detailed Data Explorer"

    if measures and dimensions:
        return f"{format_list(measures[:2])} by {format_list(dimensions[:2])}"
    if measures:
        return format_list(measures[:2])
    if dimensions:
        return format_list(dimensions[:2])
    return "Analytical Chart"


def _widget_name(item: Dict[str, Any], is_kpi: bool) -> str:
    chart_type = str(item.get("type", item.get("chart_type", "chart"))).lower()
    binding = item.get("bindings", item.get("binding", {})) or {}
    measures = binding.get("measures", []) or []
    dimensions = binding.get("dimensions", []) or []
    parts = []
    if chart_type == "table":
        parts.append("table")
    if measures:
        parts.append(str(measures[0]))
    elif not is_kpi:
        parts.append(chart_type)
    if dimensions:
        if parts:
            parts.append("by")
        parts.append(str(dimensions[0]))
    slug = re.sub(r"[^a-z0-9]+", "_", "_".join(parts).lower()).strip("_")
    prefix = "kpi_" if is_kpi else "chart_"
    slug = slug or ("metric" if is_kpi else "widget")
    if not slug[0].isalpha():
        slug = f"item_{slug}"
    return f"{prefix}{slug}"


def ensure_story_labels(story: Dict[str, Any]) -> Dict[str, Any]:
    used = set()
    items = [(widget, False) for page in story.get("pages", []) for widget in page.get("widgets", [])]
    items.extend((kpi, True) for kpi in story.get("kpis", []))
    for item, is_kpi in items:
        label = item.get("label") if isinstance(item.get("label"), dict) else {}
        title = str(item.get("custom_title") or label.get("title") or _chart_title(item)).strip() or "Untitled"
        current_name = label.get("widgetName", "")
        expected_prefix = "kpi_" if is_kpi else "chart_"
        if not isinstance(current_name, str) or not current_name.startswith(expected_prefix) or not re.fullmatch(r"[a-z][a-z0-9_]*", current_name) or current_name in used:
            base = _widget_name(item, is_kpi)
            current_name = base
            suffix = 2
            while current_name in used:
                current_name = f"{base}_{suffix}"
                suffix += 1
        item["label"] = {**label, "title": title, "widgetName": current_name}
        used.add(current_name)
    return story


def _page(name: str, widgets: List[Dict[str, Any]] = None) -> Dict[str, Any]:
    return {
        "id": name.lower().replace(" ", "_"),
        "name": name,
        "layout": "responsive",
        "canvas": dict(CANVAS),
        "widgets": widgets or [],
    }


def _derive_page_title(
    template: str,
    page_index: int,
    page_widgets: List[Dict[str, Any]],
    used_names: set,
    story_context: str = "",
) -> str:
    text_bag_parts = [story_context]
    for w in page_widgets:
        text_bag_parts.append(str(w.get("custom_title") or ""))
        bindings = w.get("bindings", w.get("binding", {})) or {}
        text_bag_parts.extend(map(str, bindings.get("measures") or []))
        text_bag_parts.extend(map(str, bindings.get("dimensions") or []))
    bag = " ".join(text_bag_parts).upper()

    if page_index == 0 and template == "overview":
        if "SALES" in bag and any(k in bag for k in ("PURCHASE", "PROCURE", "SUPPLIER")):
            candidate = "Executive Overview"
        elif "SALES" in bag:
            candidate = "Sales Executive Overview"
        elif any(k in bag for k in ("PURCHASE", "PROCURE", "SUPPLIER")):
            candidate = "Procurement Executive Overview"
        else:
            candidate = "Executive Overview"
    elif template == "overview":
        candidate = "KPI & Performance Overview"
    elif template == "table":
        if any(k in bag for k in ("PURCHASE", "SUPPLIER", "PROCURE")) and "SALES" in bag:
            candidate = "Order & Fulfillment Details"
        elif any(k in bag for k in ("PURCHASE", "SUPPLIER", "PROCURE")):
            candidate = "Procurement Order Details"
        elif "SALES" in bag:
            candidate = "Sales Order Details"
        else:
            candidate = "Detailed Data Explorer"
    elif template == "visual":
        if any(k in bag for k in ("SUPPLIER", "VENDOR")):
            candidate = "Supplier & Mix Distribution"
        elif any(k in bag for k in ("PROFIT", "COST", "COMPANY")):
            candidate = "Organizational Share & Mix"
        else:
            candidate = "Composition & Mix Analysis"
    else:
        if any(k in bag for k in ("PURCHASE", "SUPPLIER", "PROCURE")) and not any(k in bag for k in ("SALESORDER", "CUSTOMER", "SOLDTO")):
            candidate = "Procurement & Supplier Analysis"
        elif any(k in bag for k in ("PROFITCENTER", "COSTCENTER", "COMPANYCODE", "FINANC")) and not any(k in bag for k in ("PURCHASE", "SALESORDER")):
            candidate = "Financial & Org Breakdowns"
        elif any(k in bag for k in ("CUSTOMER", "SOLDTO", "REGION", "COUNTRY")):
            candidate = "Customer & Regional Insights"
        elif any(k in bag for k in ("PRODUCT", "MATERIAL", "PLANT")):
            candidate = "Product & Plant Performance"
        elif "TREND" in bag or "DATE" in bag or "MONTH" in bag:
            candidate = "Operational Trends & Breakdown"
        else:
            candidate = "Analytical Deep Dive"

    final_name = candidate or f"Analytics View {page_index + 1}"
    if final_name in used_names:
        suffix = 2
        while f"{final_name} ({suffix})" in used_names:
            suffix += 1
        final_name = f"{final_name} ({suffix})"
    used_names.add(final_name)
    return final_name


def _template_pages(
    widgets: List[Dict[str, Any]],
    kpis: List[Dict[str, Any]],
    story_context: str = "",
) -> List[Dict[str, Any]]:
    """Arrange a newly generated story using Overview/Analysis/Visual/Table templates."""
    tables = [w for w in widgets if w.get("type") == "table"]
    visuals = [w for w in widgets if w.get("type") in {"pie", "donut", "gauge", "tree_map"}]
    standards = [w for w in widgets if w not in tables and w not in visuals]

    pages: List[Dict[str, Any]] = []
    used_names: set = set()
    page_number = 0

    def add_page(template: str, page_widgets: List[Dict[str, Any]], page_kpis: List[Dict[str, Any]] = None) -> None:
        nonlocal page_number
        page_idx = page_number
        page_number += 1
        page_id = f"page_{page_number}"
        display_name = _derive_page_title(template, page_idx, page_widgets, used_names, story_context=story_context)
        page = _page(f"Page_{page_number}", page_widgets)
        page["id"] = page_id
        page["display_name"] = display_name
        if template == "overview":
            num_kpis = len(page_kpis or [])
            if num_kpis <= 1:
                kpi_w, kpi_step = 1536, 1536
            elif num_kpis == 2:
                kpi_w, kpi_step = 756, 780
            elif num_kpis == 3:
                kpi_w, kpi_step = 480, 512
            else:
                kpi_w, kpi_step = 360, 384
            kpi_h = 180
            for index, kpi in enumerate(page_kpis or []):
                kpi["layout"] = {"x": 32 + (index % 4) * kpi_step, "y": 40 + (index // 4) * 200, "width": kpi_w, "height": kpi_h}
                kpi["pageId"] = page_id
            for index, widget in enumerate(page_widgets):
                widget["layout"] = {"x": 32 + (index % 2) * 768, "y": 240 + (index // 2) * 315, "width": 740, "height": 295}
        elif template == "analysis":
            for index, widget in enumerate(page_widgets):
                widget["layout"] = {"x": 32 + (index % 2) * 764, "y": 40 + (index // 2) * 344, "width": 740, "height": 320}
        elif template == "visual":
            for index, widget in enumerate(page_widgets):
                widget["layout"] = {"x": 32 + index * 504, "y": 40, "width": 480, "height": 420}
        elif template == "table":
            table = page_widgets[0]
            table["layout"] = {"x": 32, "y": 40, "width": 1536, "height": 480}
            for index, widget in enumerate(page_widgets[1:]):
                widget["layout"] = {"x": 32 + index * 764, "y": 544, "width": 740, "height": 320}
        pages.append(page)

    if kpis:
        offset = 0
        while offset < len(kpis):
            page_kpis = kpis[offset:offset + 4]
            offset += len(page_kpis)
            if page_number == 0 and standards:
                page_widgets = standards[:4]
                del standards[:len(page_widgets)]
            else:
                page_widgets = []
            add_page("overview", page_widgets, page_kpis)

    for table in tables:
        companions = standards[:2]
        del standards[:len(companions)]
        add_page("table", [table] + companions)

    while visuals:
        add_page("visual", visuals[:3])
        del visuals[:3]

    while standards:
        add_page("analysis", standards[:4])
        del standards[:4]

    if not pages:
        add_page("analysis", [])
    return pages


def validate_story_layout(story: Dict[str, Any]) -> None:
    """Raise ValueError if any generated canvas/layout violates blueprint bounds."""
    page_ids = {page["id"] for page in story.get("pages", [])}
    seen_names = set()
    for page in story.get("pages", []):
        canvas = page.get("canvas", {})
        if canvas != CANVAS:
            raise ValueError(f"Page {page.get('id')} has an invalid canvas")
        boxes = []
        page_kpis = [kpi for kpi in story.get("kpis", []) if kpi.get("pageId") == page["id"]]
        for widget in page.get("widgets", []):
            layout = widget.get("layout", {})
            _validate_box(layout, page["id"], canvas)
            _validate_label(widget, seen_names)
            boxes.append((widget.get("id"), layout))
        for kpi in page_kpis:
            layout = kpi.get("layout", {})
            _validate_box(layout, page["id"], canvas)
            _validate_label(kpi, seen_names, is_kpi=True)
            boxes.append((kpi.get("id"), layout))
        for i, (left_id, a) in enumerate(boxes):
            for right_id, b in boxes[i + 1:]:
                if a["x"] < b["x"] + b["width"] and b["x"] < a["x"] + a["width"] and a["y"] < b["y"] + b["height"] and b["y"] < a["y"] + a["height"]:
                    raise ValueError(f"Widgets {left_id} and {right_id} overlap on {page['id']}")
    for kpi in story.get("kpis", []):
        if kpi.get("pageId") not in page_ids:
            raise ValueError(f"KPI {kpi.get('id')} references a missing page")


def _validate_label(item: Dict[str, Any], seen_names: set, is_kpi: bool = False) -> None:
    label = item.get("label") or {}
    title = label.get("title")
    widget_name = label.get("widgetName")
    if not isinstance(title, str) or not title.strip():
        raise ValueError(f"Widget {item.get('id')} has no visible title")
    expected_prefix = "kpi_" if is_kpi else "chart_"
    if not isinstance(widget_name, str) or not widget_name.startswith(expected_prefix) or not re.fullmatch(r"[a-z][a-z0-9_]*", widget_name):
        raise ValueError(f"Widget {item.get('id')} has an invalid SAC widget name")
    if widget_name in seen_names:
        raise ValueError(f"SAC widget name {widget_name} is duplicated")
    seen_names.add(widget_name)


def _validate_box(layout: Dict[str, Any], page_id: str, canvas: Dict[str, Any]) -> None:
    if any(type(layout.get(key)) is not int for key in ("x", "y", "width", "height")):
        raise ValueError(f"Page {page_id} has a non-integer widget layout")
    x, y, width, height = (layout[key] for key in ("x", "y", "width", "height"))
    if width <= 0 or height <= 0 or x < 0 or y < 0:
        raise ValueError(f"Page {page_id} has invalid negative or zero widget dimensions")
    if x + width > canvas["width"]:
        layout["width"] = max(100, canvas["width"] - x)
    if y + height > canvas["height"]:
        layout["height"] = max(100, canvas["height"] - y)


def build_story_payload(
    story_id: str,
    name: str,
    widgets: List[Dict[str, Any]],
    max_widgets_per_page: int = 4,
    kpis: List[Dict[str, Any]] = None,
    story_context: str = "",
) -> Dict[str, Any]:
    kpis = kpis or []
    pages = _template_pages(
        widgets,
        kpis,
        story_context=story_context or name,
    )
    story = {
        "id": story_id,
        "name": name,
        "version": 1,
        "kpis": kpis,
        "pages": pages,
    }
    ensure_story_labels(story)
    validate_story_layout(story)
    return {**story}


def save_story_locally(story_payload: Dict[str, Any], path: str | Path) -> None:
    with open(path, "w") as f:
        json.dump(story_payload, f, indent=2)
