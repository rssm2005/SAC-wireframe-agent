"""
Pure-Python SAP CDS DDL parser (no eval, no external parser dependencies).

Supports:
- Stripping // and /* */ comments while preserving '...' string literals and @Annotations
- Parsing view-level and element-level annotations (including nested {...} and [...])
- Extracting view name, @EndUserText.label, isAnalyticalQuery, with parameters,
  source view (as select from <source>(...)), and select-list elements
  (preserving key, aliases, case ... end, and cast(...))
- Classifying elements into parameters, filters, dimensions, measures,
  calculatedKpis, and hiddenElements
- Collecting unparsed fragments in warnings instead of failing
"""

from __future__ import annotations

import re
from typing import Any, Dict, List, Optional, Tuple


def strip_comments(ddl: str) -> str:
    """Strip // and /* */ comments while preserving '...' string literals and @Annotations."""
    out: List[str] = []
    n = len(ddl)
    i = 0
    in_string = False

    while i < n:
        ch = ddl[i]
        if in_string:
            out.append(ch)
            if ch == "'":
                # Escaped single quote '' inside string literal
                if i + 1 < n and ddl[i + 1] == "'":
                    out.append(ddl[i + 1])
                    i += 2
                    continue
                in_string = False
            i += 1
            continue

        if ch == "'":
            in_string = True
            out.append(ch)
            i += 1
            continue

        if ch == "/" and i + 1 < n:
            nxt = ddl[i + 1]
            if nxt == "/":
                i += 2
                while i < n and ddl[i] != "\n":
                    i += 1
                continue
            if nxt == "*":
                i += 2
                while i + 1 < n and not (ddl[i] == "*" and ddl[i + 1] == "/"):
                    if ddl[i] == "\n":
                        out.append("\n")
                    i += 1
                i += 2 if i + 1 < n else 1
                out.append(" ")
                continue

        out.append(ch)
        i += 1

    return "".join(out)


def _skip_ws(text: str, pos: int) -> int:
    n = len(text)
    while pos < n and text[pos].isspace():
        pos += 1
    return pos


def _parse_string_literal(text: str, pos: int) -> Tuple[str, int]:
    """Parse '...' string literal starting at pos (which must be ')."""
    n = len(text)
    pos += 1  # skip opening '
    chars: List[str] = []
    while pos < n:
        ch = text[pos]
        if ch == "'":
            if pos + 1 < n and text[pos + 1] == "'":
                chars.append("'")
                pos += 2
                continue
            return "".join(chars), pos + 1
        chars.append(ch)
        pos += 1
    return "".join(chars), pos


def _parse_value(text: str, pos: int) -> Tuple[Any, int]:
    """Parse an annotation value (string, bool, number, #ENUM, {...}, [...]) without eval."""
    n = len(text)
    pos = _skip_ws(text, pos)
    if pos >= n:
        return None, pos

    ch = text[pos]

    if ch == "'":
        return _parse_string_literal(text, pos)

    if ch == "{":
        return _parse_object(text, pos)

    if ch == "[":
        return _parse_array(text, pos)

    # Read token until delimiter
    start = pos
    while pos < n and text[pos] not in ",}]:\n\r\t ":
        pos += 1
    token = text[start:pos].strip()

    low = token.lower()
    if low == "true":
        return True, pos
    if low == "false":
        return False, pos
    if low == "null":
        return None, pos
    if re.fullmatch(r"-?\d+", token):
        try:
            return int(token), pos
        except ValueError:
            pass
    if re.fullmatch(r"-?\d+\.\d+", token):
        try:
            return float(token), pos
        except ValueError:
            pass
    return token, pos


def _parse_object(text: str, pos: int) -> Tuple[Dict[str, Any], int]:
    """Parse { key: value, ... } starting at '{'."""
    n = len(text)
    pos += 1  # skip '{'
    obj: Dict[str, Any] = {}
    while pos < n:
        pos = _skip_ws(text, pos)
        if pos >= n:
            break
        if text[pos] == "}":
            return obj, pos + 1
        if text[pos] == ",":
            pos += 1
            continue

        # Parse key (identifier or dotted identifier)
        k_start = pos
        while pos < n and (text[pos].isalnum() or text[pos] in "_.$"):
            pos += 1
        key = text[k_start:pos].strip()
        if not key:
            # Advance to avoid infinite loop on unexpected char
            pos += 1
            continue

        pos = _skip_ws(text, pos)
        if pos < n and text[pos] == ":":
            pos += 1
            val, pos = _parse_value(text, pos)
            obj[key] = val
        else:
            obj[key] = True
    return obj, pos


def _parse_array(text: str, pos: int) -> Tuple[List[Any], int]:
    """Parse [ item, ... ] starting at '['."""
    n = len(text)
    pos += 1  # skip '['
    arr: List[Any] = []
    while pos < n:
        pos = _skip_ws(text, pos)
        if pos >= n:
            break
        if text[pos] == "]":
            return arr, pos + 1
        if text[pos] == ",":
            pos += 1
            continue
        val, pos = _parse_value(text, pos)
        arr.append(val)
    return arr, pos


def _consume_annotations(text: str, pos: int) -> Tuple[Dict[str, Any], int]:
    """Consume consecutive @Annotation... entries starting at pos."""
    n = len(text)
    anns: Dict[str, Any] = {}
    while pos < n:
        pos = _skip_ws(text, pos)
        if pos >= n or text[pos] != "@":
            break
        pos += 1  # skip '@'
        k_start = pos
        while pos < n and (text[pos].isalnum() or text[pos] in "_.$"):
            pos += 1
        key = text[k_start:pos].strip()
        pos = _skip_ws(text, pos)
        if pos < n and text[pos] == ":":
            pos += 1
            val, pos = _parse_value(text, pos)
            anns[key] = val
        else:
            anns[key] = True
    return anns, pos


def _ann_get(anns: Dict[str, Any], dotted_path: str, default: Any = None) -> Any:
    """
    Lookup a dotted annotation path in an annotation dict, supporting both
    flat keys ('AnalyticsDetails.query.axis') and nested dicts
    ({'AnalyticsDetails.query': {'axis': ...}} or {'AnalyticsDetails': {'query': {'axis': ...}}}).
    """
    if not anns:
        return default
    if dotted_path in anns:
        return anns[dotted_path]

    parts = dotted_path.split(".")
    # Try splitting at every prefix length
    for split_idx in range(len(parts) - 1, 0, -1):
        prefix = ".".join(parts[:split_idx])
        if prefix in anns and isinstance(anns[prefix], dict):
            rest = ".".join(parts[split_idx:])
            val = _ann_get(anns[prefix], rest, default=None)
            if val is not None:
                return val
    return default


def _split_top_level(text: str, sep: str = ",") -> List[str]:
    """Split text by sep at top-level (ignoring (), {}, [], '...', and case...end)."""
    parts: List[str] = []
    n = len(text)
    i = 0
    start = 0
    paren = 0
    brace = 0
    bracket = 0
    case_depth = 0
    in_string = False

    while i < n:
        ch = text[i]
        if in_string:
            if ch == "'":
                if i + 1 < n and text[i + 1] == "'":
                    i += 2
                    continue
                in_string = False
            i += 1
            continue

        if ch == "'":
            in_string = True
            i += 1
            continue

        if ch == "(":
            paren += 1
        elif ch == ")" and paren > 0:
            paren -= 1
        elif ch == "{":
            brace += 1
        elif ch == "}" and brace > 0:
            brace -= 1
        elif ch == "[":
            bracket += 1
        elif ch == "]" and bracket > 0:
            bracket -= 1
        elif ch.isalpha() or ch == "_":
            j = i
            while j < n and (text[j].isalnum() or text[j] == "_"):
                j += 1
            word = text[i:j].lower()
            if word == "case":
                case_depth += 1
            elif word == "end" and case_depth > 0:
                case_depth -= 1
            i = j
            continue

        if ch == sep and paren == 0 and brace == 0 and bracket == 0 and case_depth == 0:
            parts.append(text[start:i])
            start = i + 1

        i += 1

    tail = text[start:]
    if tail.strip():
        parts.append(tail)
    return parts


def _find_matching_brace(text: str, open_pos: int) -> int:
    """Find matching '}' for '{' at open_pos, ignoring strings."""
    n = len(text)
    depth = 0
    i = open_pos
    in_string = False
    while i < n:
        ch = text[i]
        if in_string:
            if ch == "'":
                if i + 1 < n and text[i + 1] == "'":
                    i += 2
                    continue
                in_string = False
            i += 1
            continue
        if ch == "'":
            in_string = True
        elif ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                return i
        i += 1
    return -1


def _find_matching_paren(text: str, open_pos: int) -> int:
    """Find matching ')' for '(' at open_pos, ignoring strings."""
    n = len(text)
    depth = 0
    i = open_pos
    in_string = False
    while i < n:
        ch = text[i]
        if in_string:
            if ch == "'":
                if i + 1 < n and text[i + 1] == "'":
                    i += 2
                    continue
                in_string = False
            i += 1
            continue
        if ch == "'":
            in_string = True
        elif ch == "(":
            depth += 1
        elif ch == ")":
            depth -= 1
            if depth == 0:
                return i
        i += 1
    return -1


def _split_top_level_alias(expr: str) -> Tuple[str, Optional[str]]:
    """
    Split '<expression> as <alias>' at top-level (depth 0 for (), {}, [], case...end).
    Preserves 'cast(x as type)' and 'case ... end as alias'.
    """
    n = len(expr)
    i = 0
    paren = 0
    brace = 0
    bracket = 0
    case_depth = 0
    in_string = False
    last_as_pos: Optional[int] = None

    while i < n:
        ch = expr[i]
        if in_string:
            if ch == "'":
                if i + 1 < n and expr[i + 1] == "'":
                    i += 2
                    continue
                in_string = False
            i += 1
            continue

        if ch == "'":
            in_string = True
            i += 1
            continue

        if ch == "(":
            paren += 1
        elif ch == ")" and paren > 0:
            paren -= 1
        elif ch == "{":
            brace += 1
        elif ch == "}" and brace > 0:
            brace -= 1
        elif ch == "[":
            bracket += 1
        elif ch == "]" and bracket > 0:
            bracket -= 1
        elif ch.isalpha() or ch == "_":
            j = i
            while j < n and (expr[j].isalnum() or expr[j] == "_"):
                j += 1
            word = expr[i:j].lower()
            if word == "case":
                case_depth += 1
            elif word == "end" and case_depth > 0:
                case_depth -= 1
            elif word == "as" and paren == 0 and brace == 0 and bracket == 0 and case_depth == 0:
                last_as_pos = i
            i = j
            continue

        i += 1

    if last_as_pos is not None:
        left = expr[:last_as_pos].strip()
        right = expr[last_as_pos + 2 :].strip().rstrip(";")
        # Ensure right is a valid simple identifier
        m = re.match(r"^([A-Za-z_/$][A-Za-z0-9_/$]*)$", right)
        if m:
            return left, m.group(1)
    return expr.strip().rstrip(";"), None


def _parse_parameters_block(block: str, warnings: List[str]) -> List[Dict[str, Any]]:
    """Parse CDS 'with parameters ...' block."""
    params: List[Dict[str, Any]] = []
    chunks = _split_top_level(block, sep=",")
    for raw_chunk in chunks:
        chunk = raw_chunk.strip()
        if not chunk:
            continue
        anns, pos = _consume_annotations(chunk, 0)
        rest = chunk[pos:].strip()
        m = re.match(r"^([A-Za-z_/$][A-Za-z0-9_/$]*)\s*:\s*(.+)$", rest, re.DOTALL)
        if not m:
            warnings.append(f"Unparsed parameter fragment: {chunk[:120]}")
            continue
        p_name = m.group(1).strip()
        p_type = re.sub(r"\s+", " ", m.group(2).strip())
        params.append(
            {
                "name": p_name,
                "type": p_type,
                "systemField": _ann_get(anns, "Environment.systemField"),
                "label": _ann_get(anns, "EndUserText.label") or p_name,
                "defaultValue": _ann_get(anns, "Consumption.defaultValue"),
                "annotations": anns,
            }
        )
    return params


def _find_keyword_outside_strings(text: str, keyword: str, start: int = 0) -> int:
    """Find whole-word keyword (case-insensitive) outside string literals and parens."""
    n = len(text)
    kw_low = keyword.lower()
    i = start
    paren = 0
    in_string = False
    while i < n:
        ch = text[i]
        if in_string:
            if ch == "'":
                if i + 1 < n and text[i + 1] == "'":
                    i += 2
                    continue
                in_string = False
            i += 1
            continue
        if ch == "'":
            in_string = True
            i += 1
            continue
        if ch == "(":
            paren += 1
        elif ch == ")" and paren > 0:
            paren -= 1
        elif paren == 0 and (ch.isalpha() or ch == "_"):
            j = i
            while j < n and (text[j].isalnum() or text[j] == "_"):
                j += 1
            if text[i:j].lower() == kw_low:
                return i
            i = j
            continue
        i += 1
    return -1


def parse_cds_ddl(ddl_text: str) -> Dict[str, Any]:
    """
    Parse SAP CDS DDL source text into structured metadata.
    Never uses eval(); unparsed fragments are recorded in warnings.
    """
    warnings: List[str] = []
    cleaned = strip_comments(ddl_text or "")

    # 1. View-level annotations at the top of the file
    view_anns, pos = _consume_annotations(cleaned, 0)

    # 2. Match 'define [transient|root] view [entity] <VIEW_NAME>'
    header_slice = cleaned[pos:]
    view_match = re.search(
        r"\bdefine\s+(?:(?:transient|root)\s+)*view\s+(?:entity\s+)?([A-Za-z0-9_/$]+)",
        header_slice,
        re.IGNORECASE,
    )
    if not view_match:
        warnings.append("Could not locate 'define view <name>' declaration in DDL source.")
        return {
            "view": None,
            "label": _ann_get(view_anns, "EndUserText.label"),
            "isAnalyticalQuery": _ann_get(view_anns, "Analytics.query") is True,
            "sourceView": None,
            "sourceParameters": None,
            "parameters": [],
            "filters": [],
            "dimensions": [],
            "measures": [],
            "calculatedKpis": [],
            "hiddenElements": [],
            "elements": [],
            "viewAnnotations": view_anns,
            "warnings": warnings,
        }

    view_name = view_match.group(1).strip()
    after_view_pos = pos + view_match.end()

    # 3. Locate 'as select from <source>'
    as_select_match = re.search(
        r"\bas\s+select\s+from\s+([A-Za-z0-9_/$]+)",
        cleaned[after_view_pos:],
        re.IGNORECASE,
    )

    parameters: List[Dict[str, Any]] = []
    source_view: Optional[str] = None
    source_params: Optional[str] = None
    search_brace_from = after_view_pos

    if as_select_match:
        between = cleaned[after_view_pos : after_view_pos + as_select_match.start()]
        wp_match = re.search(r"\bwith\s+parameters\b", between, re.IGNORECASE)
        if wp_match:
            param_block = between[wp_match.end() :].strip()
            parameters = _parse_parameters_block(param_block, warnings)

        source_view = as_select_match.group(1).strip()
        after_src_pos = after_view_pos + as_select_match.end()
        after_src_ws = _skip_ws(cleaned, after_src_pos)
        if after_src_ws < len(cleaned) and cleaned[after_src_ws] == "(":
            close_p = _find_matching_paren(cleaned, after_src_ws)
            if close_p != -1:
                source_params = cleaned[after_src_ws + 1 : close_p].strip()
                search_brace_from = close_p + 1
            else:
                warnings.append("Unclosed parameter list on 'as select from' source view.")
                search_brace_from = after_src_ws
        else:
            search_brace_from = after_src_pos
    else:
        warnings.append("Could not locate 'as select from <source>' clause.")

    # 4. Find the select-list '{ ... }'
    open_brace = cleaned.find("{", search_brace_from)
    close_brace = _find_matching_brace(cleaned, open_brace) if open_brace != -1 else -1

    filters: List[Dict[str, Any]] = []
    dimensions: List[Dict[str, Any]] = []
    measures: List[Dict[str, Any]] = []
    calculated_kpis: List[Dict[str, Any]] = []
    hidden_elements: List[Dict[str, Any]] = []
    all_elements: List[Dict[str, Any]] = []

    if open_brace == -1 or close_brace == -1:
        warnings.append("Could not locate select-list '{ ... }' block.")
    else:
        body = cleaned[open_brace + 1 : close_brace]
        raw_items = _split_top_level(body, sep=",")
        for raw_item in raw_items:
            item = raw_item.strip()
            if not item:
                continue

            el_anns, el_pos = _consume_annotations(item, 0)
            rest = item[el_pos:].strip()
            if not rest:
                warnings.append(f"Annotation without element expression: {item[:120]}")
                continue

            # Skip pure association/composition declarations exposed in projection
            if re.match(r"^(?:association|composition)\b", rest, re.IGNORECASE):
                continue

            is_key = False
            key_match = re.match(r"^key\s+", rest, re.IGNORECASE)
            if key_match:
                is_key = True
                rest = rest[key_match.end() :].strip()

            expr, alias = _split_top_level_alias(rest)
            if not expr:
                warnings.append(f"Unparsed select element: {item[:120]}")
                continue

            if alias:
                el_name = alias
            else:
                # Derive name from simple path like SalesOrder.SalesOrder or _Assoc
                cleaned_expr = expr.strip()
                if "." in cleaned_expr and re.fullmatch(r"[A-Za-z0-9_/$]+(?:\.[A-Za-z0-9_/$]+)+", cleaned_expr):
                    el_name = cleaned_expr.split(".")[-1]
                else:
                    el_name = cleaned_expr

            label = _ann_get(el_anns, "EndUserText.label") or el_name
            is_hidden = _ann_get(el_anns, "Consumption.hidden") is True

            el_record = {
                "name": el_name,
                "label": label,
                "key": is_key,
                "expression": expr,
                "alias": alias,
                "hidden": is_hidden,
                "annotations": el_anns,
            }
            all_elements.append(el_record)

            if is_hidden:
                hidden_elements.append(
                    {
                        "name": el_name,
                        "label": label,
                        "key": is_key,
                        "expression": expr,
                        "annotations": el_anns,
                    }
                )
                continue

            # Filter / Prompt classification
            cons_filter = _ann_get(el_anns, "Consumption.filter")
            if cons_filter is not None:
                f_dict = cons_filter if isinstance(cons_filter, dict) else {}
                filters.append(
                    {
                        "name": el_name,
                        "label": label,
                        "selectionType": f_dict.get("selectionType"),
                        "multipleSelections": f_dict.get("multipleSelections"),
                        "mandatory": f_dict.get("mandatory"),
                        "defaultValue": f_dict.get("defaultValue"),
                    }
                )

            # Calculated KPI classification
            formula = _ann_get(el_anns, "AnalyticsDetails.query.formula")
            if formula is not None:
                calculated_kpis.append(
                    {
                        "name": el_name,
                        "label": label,
                        "formula": formula,
                        "decimals": _ann_get(el_anns, "AnalyticsDetails.query.decimals"),
                        "expression": expr,
                        "annotations": el_anns,
                    }
                )
                continue

            # Measure classification
            currency_code = _ann_get(el_anns, "Semantics.amount.currencyCode")
            unit_of_measure = _ann_get(el_anns, "Semantics.quantity.unitOfMeasure")
            agg_default = _ann_get(el_anns, "Aggregation.default") or _ann_get(el_anns, "DefaultAggregation")
            exc_agg = _ann_get(el_anns, "AnalyticsDetails.exceptionAggregationSteps")
            query_axis = _ann_get(el_anns, "AnalyticsDetails.query.axis")

            expr_low = (expr or "").lower()
            is_columns_axis = str(query_axis or "").upper() == "#COLUMNS"
            is_numeric_expr = any(
                tok in expr_low
                for tok in (
                    "abap.curr", "abap.quan", "abap.dec", "abap.fltp",
                    "curr_to_decfloat", "currency_conversion(", "unit_conversion(",
                    "sum(", "avg(", "count(",
                )
            )
            name_low = el_name.lower()
            is_dim_suffix = name_low.endswith((
                "currency", "unit", "uom", "code", "id", "key", "date", "year",
                "month", "quarter", "band", "type", "status", "group", "name",
                "text", "description", "flag", "indicator",
            ))
            is_measure_name = (
                not is_key
                and not is_dim_suffix
                and any(
                    tok in name_low
                    for tok in (
                        "amount", "amt", "quantity", "qty", "numberof", "count",
                        "revenue", "sales", "margin", "profit", "cost", "tax",
                        "discount", "price", "rate", "ratio", "balance", "value",
                        "volume", "weight", "net", "gross", "target", "actual",
                    )
                )
            )

            if any(v is not None for v in (currency_code, unit_of_measure, agg_default, exc_agg)) or is_columns_axis or is_numeric_expr or is_measure_name:
                inferred_agg = agg_default or ("AVG" if any(k in name_low for k in ("price", "rate", "ratio", "pct", "percent", "margin")) else "SUM")
                measures.append(
                    {
                        "name": el_name,
                        "label": label,
                        "expression": expr,
                        "key": is_key,
                        "currencyCode": currency_code,
                        "unitOfMeasure": unit_of_measure,
                        "aggregation": inferred_agg,
                        "exceptionAggregationSteps": exc_agg,
                        "decimals": _ann_get(el_anns, "AnalyticsDetails.query.decimals"),
                    }
                )
                continue

            # Dimension classification (default for non-hidden, non-measure, non-formula)
            dimensions.append(
                {
                    "name": el_name,
                    "label": label,
                    "key": is_key,
                    "expression": expr,
                    "axis": _ann_get(el_anns, "AnalyticsDetails.query.axis"),
                    "display": _ann_get(el_anns, "AnalyticsDetails.query.display"),
                }
            )

    return {
        "view": view_name,
        "label": _ann_get(view_anns, "EndUserText.label") or view_name,
        "isAnalyticalQuery": _ann_get(view_anns, "Analytics.query") is True,
        "sourceView": source_view,
        "sourceParameters": source_params,
        "parameters": parameters,
        "filters": filters,
        "dimensions": dimensions,
        "measures": measures,
        "calculatedKpis": calculated_kpis,
        "hiddenElements": hidden_elements,
        "elements": all_elements,
        "viewAnnotations": view_anns,
        "warnings": warnings,
    }
