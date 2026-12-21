"""
EDMX ($metadata) Parser using lxml for SAP OData V2 / CDS Analytical Models.
"""

from __future__ import annotations

import difflib
from typing import Any, Dict, List, Optional, Tuple

from lxml import etree

SAP_NS = "http://www.sap.com/Protocols/SAPData"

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

DIMENSION_EDM_TYPES = {
    "Edm.String",
    "Edm.DateTime",
    "Edm.DateTimeOffset",
    "Edm.Time",
    "Edm.Boolean",
    "Edm.Guid",
}


class EntitySetNotFoundError(Exception):
    """Raised when a requested EntitySet is not found in $metadata."""

    def __init__(self, model_name: str, close_matches: List[str]):
        self.model_name = model_name
        self.close_matches = close_matches
        hint = f" Did you mean: {', '.join(close_matches)}?" if close_matches else ""
        super().__init__(f"EntitySet '{model_name}' not found in $metadata.{hint}")


def _parse_xml_root(xml: bytes | str) -> etree._Element:
    data = xml.encode("utf-8") if isinstance(xml, str) else xml
    parser = etree.XMLParser(resolve_entities=False, no_network=True, recover=False)
    return etree.fromstring(data, parser=parser)


def _local_name(tag: str) -> str:
    if isinstance(tag, str) and "}" in tag:
        return tag.split("}", 1)[1]
    return str(tag)


def _iter_elements(root: etree._Element, local_name: str):
    for elem in root.iter():
        if isinstance(elem.tag, str) and _local_name(elem.tag) == local_name:
            yield elem


def _sap_attr(elem: etree._Element, attr_name: str) -> Optional[str]:
    """Read sap:<attr_name> regardless of exact SAP namespace prefix/URI."""
    direct = elem.attrib.get(f"{{{SAP_NS}}}{attr_name}")
    if direct is not None:
        return direct
    for k, v in elem.attrib.items():
        if "}" in k and k.split("}", 1)[1] == attr_name and "sap" in k.lower():
            return v
    return None


def _extract_sap_annotations(elem: etree._Element) -> Dict[str, str]:
    """Collect all sap:* attributes on an element for raw annotation inspection."""
    out: Dict[str, str] = {}
    for k, v in elem.attrib.items():
        if "}" in k:
            ns, local = k.split("}", 1)
            if ns == SAP_NS or "sap" in ns.lower():
                out[f"sap:{local}"] = v
    return out


def _strip_ns(qualified_name: str) -> str:
    if not qualified_name:
        return ""
    return qualified_name.rsplit(".", 1)[-1]


def list_entity_sets(xml: bytes | str) -> List[Dict[str, Any]]:
    """Return all EntitySets sorted by name."""
    root = _parse_xml_root(xml)
    entity_types_by_name = {
        et.attrib.get("Name", ""): et
        for et in _iter_elements(root, "EntityType")
        if et.attrib.get("Name")
    }

    items: List[Dict[str, Any]] = []
    for es in _iter_elements(root, "EntitySet"):
        name = es.attrib.get("Name")
        if not name:
            continue
        entity_type_full = es.attrib.get("EntityType", "")
        entity_type_short = _strip_ns(entity_type_full)
        et_elem = entity_types_by_name.get(entity_type_short)

        es_sem = _sap_attr(es, "semantics")
        et_sem = _sap_attr(et_elem, "semantics") if et_elem is not None else None
        semantics = es_sem or et_sem

        items.append({
            "name": name,
            "entity_type": entity_type_full,
            "sap_label": _sap_attr(es, "label") or (_sap_attr(et_elem, "label") if et_elem is not None else None),
            "sap_semantics": semantics,
            "is_aggregate": semantics == "aggregate",
            "is_parameters": semantics == "parameters" or name.endswith("Parameters"),
        })

    items.sort(key=lambda x: x["name"].lower())
    return items


def _parse_property(prop_elem: etree._Element, key_names: set[str]) -> Dict[str, Any]:
    name = prop_elem.attrib.get("Name", "")
    edm_type = prop_elem.attrib.get("Type", "")
    max_length_raw = prop_elem.attrib.get("MaxLength")
    nullable_raw = prop_elem.attrib.get("Nullable")
    is_key = name in key_names

    sap_label = _sap_attr(prop_elem, "label")
    sap_text = _sap_attr(prop_elem, "text")
    sap_unit = _sap_attr(prop_elem, "unit")
    sap_filterable = _sap_attr(prop_elem, "filterable")
    sap_sortable = _sap_attr(prop_elem, "sortable")
    sap_agg_role = _sap_attr(prop_elem, "aggregation-role")
    sap_parameter = _sap_attr(prop_elem, "parameter")
    sap_req_filter = _sap_attr(prop_elem, "required-in-filter")
    sap_filter_restriction = _sap_attr(prop_elem, "filter-restriction")

    return {
        "name": name,
        "type": edm_type,
        "max_length": int(max_length_raw) if max_length_raw and max_length_raw.isdigit() else max_length_raw,
        "nullable": nullable_raw.lower() != "false" if nullable_raw is not None else True,
        "is_key": is_key,
        "sap_label": sap_label,
        "sap_text": sap_text,
        "sap_unit": sap_unit,
        "sap_filterable": sap_filterable.lower() != "false" if sap_filterable is not None else True,
        "sap_sortable": sap_sortable.lower() != "false" if sap_sortable is not None else True,
        "sap_aggregation_role": sap_agg_role,
        "sap_parameter": sap_parameter,
        "sap_required_in_filter": (sap_req_filter or "").lower() == "true",
        "sap_filter_restriction": sap_filter_restriction,
        "raw_annotations": _extract_sap_annotations(prop_elem),
    }


def _extract_entity_type_details(et_elem: etree._Element) -> Tuple[List[str], List[Dict[str, Any]], List[Dict[str, Any]]]:
    key_names_list: List[str] = []
    for key_elem in et_elem:
        if _local_name(key_elem.tag) == "Key":
            for pref in key_elem:
                if _local_name(pref.tag) == "PropertyRef" and pref.attrib.get("Name"):
                    key_names_list.append(pref.attrib["Name"])

    key_set = set(key_names_list)
    properties: List[Dict[str, Any]] = []
    nav_props: List[Dict[str, Any]] = []

    for child in et_elem:
        lname = _local_name(child.tag)
        if lname == "Property":
            properties.append(_parse_property(child, key_set))
        elif lname == "NavigationProperty":
            nav_props.append({
                "name": child.attrib.get("Name", ""),
                "relationship": child.attrib.get("Relationship", ""),
                "from_role": child.attrib.get("FromRole", ""),
                "to_role": child.attrib.get("ToRole", ""),
                "raw_annotations": _extract_sap_annotations(child),
            })

    return key_names_list, properties, nav_props


def _collect_associations(root: etree._Element) -> Tuple[Dict[str, Dict[str, Any]], Dict[str, Dict[str, Any]]]:
    associations: Dict[str, Dict[str, Any]] = {}
    for assoc in _iter_elements(root, "Association"):
        name = assoc.attrib.get("Name", "")
        if not name:
            continue
        ends: List[Dict[str, Any]] = []
        ref_constraint: Optional[Dict[str, Any]] = None
        for child in assoc:
            lname = _local_name(child.tag)
            if lname == "End":
                ends.append({
                    "role": child.attrib.get("Role", ""),
                    "type": child.attrib.get("Type", ""),
                    "multiplicity": child.attrib.get("Multiplicity", ""),
                })
            elif lname == "ReferentialConstraint":
                principal = None
                dependent = None
                for rc_child in child:
                    rc_lname = _local_name(rc_child.tag)
                    props = [
                        p.attrib.get("Name", "")
                        for p in rc_child
                        if _local_name(p.tag) == "PropertyRef" and p.attrib.get("Name")
                    ]
                    if rc_lname == "Principal":
                        principal = {"role": rc_child.attrib.get("Role", ""), "properties": props}
                    elif rc_lname == "Dependent":
                        dependent = {"role": rc_child.attrib.get("Role", ""), "properties": props}
                ref_constraint = {"principal": principal, "dependent": dependent}

        associations[name] = {
            "name": name,
            "ends": ends,
            "referential_constraint": ref_constraint,
        }

    assoc_sets: Dict[str, Dict[str, Any]] = {}
    for aset in _iter_elements(root, "AssociationSet"):
        rel_short = _strip_ns(aset.attrib.get("Association", ""))
        ends = []
        for child in aset:
            if _local_name(child.tag) == "End":
                ends.append({
                    "role": child.attrib.get("Role", ""),
                    "entity_set": child.attrib.get("EntitySet", ""),
                })
        if rel_short:
            assoc_sets[rel_short] = {
                "name": aset.attrib.get("Name", ""),
                "association": aset.attrib.get("Association", ""),
                "ends": ends,
            }

    return associations, assoc_sets


def _build_param_list(properties: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    params: List[Dict[str, Any]] = []
    for p in properties:
        mandatory = (
            not p["nullable"]
            or p["is_key"]
            or (p.get("sap_parameter") or "").lower() == "mandatory"
        )
        params.append({
            "name": p["name"],
            "type": p["type"],
            "label": p["sap_label"] or p["name"],
            "max_length": p["max_length"],
            "nullable": p["nullable"],
            "mandatory": mandatory,
            "sap_parameter": p.get("sap_parameter"),
        })
    return params


def _classify_properties(properties: List[Dict[str, Any]]) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]], List[Dict[str, Any]]]:
    has_explicit_role = any(
        (p.get("sap_aggregation_role") or "").lower() in ("dimension", "measure")
        for p in properties
    )
    dimensions: List[Dict[str, Any]] = []
    measures: List[Dict[str, Any]] = []
    other_properties: List[Dict[str, Any]] = []

    if has_explicit_role:
        for p in properties:
            role = (p.get("sap_aggregation_role") or "").lower()
            if role == "dimension":
                dimensions.append(p)
            elif role == "measure":
                measures.append(p)
            else:
                other_properties.append(p)
    else:
        for p in properties:
            edm_type = p.get("type", "")
            if p.get("sap_unit") or (not p.get("is_key") and edm_type in NUMERIC_EDM_TYPES):
                measures.append(p)
            elif p.get("is_key") or edm_type in DIMENSION_EDM_TYPES:
                dimensions.append(p)
            else:
                other_properties.append(p)

    return dimensions, measures, other_properties


def parse_model_metadata(xml: bytes | str, model_name: str) -> Dict[str, Any]:
    """
    Parse EDMX $metadata for a specific EntitySet (case-insensitive).
    Raises EntitySetNotFoundError with up to 5 close matches if not found.
    """
    root = _parse_xml_root(xml)

    entity_sets_by_lower: Dict[str, etree._Element] = {}
    all_entity_set_names: List[str] = []
    for es in _iter_elements(root, "EntitySet"):
        es_name = es.attrib.get("Name")
        if es_name:
            entity_sets_by_lower[es_name.lower()] = es
            all_entity_set_names.append(es_name)

    target_es = entity_sets_by_lower.get(model_name.strip().lower())
    if target_es is None:
        # Case-insensitive difflib matching, mapping back to canonical names
        lower_to_canon = {n.lower(): n for n in all_entity_set_names}
        close_lower = difflib.get_close_matches(
            model_name.strip().lower(),
            list(lower_to_canon.keys()),
            n=5,
            cutoff=0.3,
        )
        close_matches = [lower_to_canon[c] for c in close_lower]
        raise EntitySetNotFoundError(model_name=model_name, close_matches=close_matches)

    canonical_es_name = target_es.attrib["Name"]
    entity_types_by_name = {
        et.attrib["Name"]: et
        for et in _iter_elements(root, "EntityType")
        if et.attrib.get("Name")
    }

    target_et_full = target_es.attrib.get("EntityType", "")
    target_et_short = _strip_ns(target_et_full)
    target_et = entity_types_by_name.get(target_et_short)
    if target_et is None:
        raise ValueError(f"EntityType '{target_et_full}' referenced by EntitySet '{canonical_es_name}' not found.")

    es_semantics = _sap_attr(target_es, "semantics")
    et_semantics = _sap_attr(target_et, "semantics")
    sap_semantics = es_semantics or et_semantics

    key_properties, properties, nav_props = _extract_entity_type_details(target_et)
    associations, assoc_sets = _collect_associations(root)

    # Resolve NavigationProperties with their Association & AssociationSet details
    resolved_navs: List[Dict[str, Any]] = []
    for nav in nav_props:
        rel_short = _strip_ns(nav["relationship"])
        assoc_info = associations.get(rel_short, {})
        aset_info = assoc_sets.get(rel_short, {})
        target_entity_set = None
        for end in aset_info.get("ends", []):
            if end.get("role") == nav["to_role"]:
                target_entity_set = end.get("entity_set")
        resolved_navs.append({
            **nav,
            "target_entity_set": target_entity_set,
            "association": assoc_info,
            "association_set": aset_info,
        })

    # Detect parameterized CDS queries & resolve linked parameter/results EntitySets
    has_param_props = any(bool(p.get("sap_parameter")) for p in properties)
    is_self_param_es = (
        es_semantics == "parameters"
        or et_semantics == "parameters"
        or canonical_es_name.endswith("Parameters")
        or has_param_props
    )

    is_parameterized = is_self_param_es
    parameter_entity_set: Optional[str] = None
    results_navigation_property: Optional[str] = None
    parameters: List[Dict[str, Any]] = []

    if is_self_param_es:
        parameter_entity_set = canonical_es_name
        parameters = _build_param_list(properties)
        # Check if a NavigationProperty (typically "Results") leads to the aggregate Results EntitySet
        for rnav in resolved_navs:
            t_es_name = rnav.get("target_entity_set")
            if t_es_name and t_es_name.lower() in entity_sets_by_lower:
                results_navigation_property = rnav["name"]
                t_es = entity_sets_by_lower[t_es_name.lower()]
                t_et = entity_types_by_name.get(_strip_ns(t_es.attrib.get("EntityType", "")))
                if t_et is not None:
                    # Merge results entity semantics & properties for analytical exploration
                    res_sem = _sap_attr(t_es, "semantics") or _sap_attr(t_et, "semantics")
                    if res_sem == "aggregate":
                        sap_semantics = "aggregate"
                    res_keys, res_props, _ = _extract_entity_type_details(t_et)
                    key_properties = res_keys or key_properties
                    properties = res_props
                break
    else:
        # Check if any AssociationSet links a Parameter EntitySet to this EntitySet
        for rel_short, aset in assoc_sets.items():
            ends = aset.get("ends", [])
            end_names = [e.get("entity_set") for e in ends]
            if canonical_es_name in end_names:
                other_names = [n for n in end_names if n and n != canonical_es_name]
                for other_name in other_names:
                    other_es = entity_sets_by_lower.get(other_name.lower())
                    if other_es is None:
                        continue
                    other_et = entity_types_by_name.get(_strip_ns(other_es.attrib.get("EntityType", "")))
                    other_sem = _sap_attr(other_es, "semantics") or (
                        _sap_attr(other_et, "semantics") if other_et is not None else None
                    )
                    if other_sem == "parameters" or other_name.endswith("Parameters"):
                        is_parameterized = True
                        parameter_entity_set = other_name
                        if other_et is not None:
                            _, param_props, param_navs = _extract_entity_type_details(other_et)
                            parameters = _build_param_list(param_props)
                            for pn in param_navs:
                                p_aset = assoc_sets.get(_strip_ns(pn["relationship"]), {})
                                for p_end in p_aset.get("ends", []):
                                    if p_end.get("role") == pn["to_role"] and p_end.get("entity_set") == canonical_es_name:
                                        results_navigation_property = pn["name"]
                                        break
                        break
            if is_parameterized:
                break

    is_aggregate = (
        es_semantics == "aggregate"
        or et_semantics == "aggregate"
        or sap_semantics == "aggregate"
    )

    required_filters = [
        {
            "name": p["name"],
            "label": p["sap_label"] or p["name"],
            "type": p["type"],
            "filter_restriction": "interval" if p.get("sap_filter_restriction") == "interval" else "single-value",
        }
        for p in properties
        if p.get("sap_required_in_filter")
    ]

    dimensions, measures, other_properties = _classify_properties(properties)

    raw_model_annotations = {
        "entity_set": _extract_sap_annotations(target_es),
        "entity_type": _extract_sap_annotations(target_et),
    }

    return {
        "model_name": canonical_es_name,
        "entity_type": target_et_full,
        "sap_label": _sap_attr(target_es, "label") or _sap_attr(target_et, "label") or canonical_es_name,
        "sap_semantics": sap_semantics,
        "is_aggregate": is_aggregate,
        "is_parameterized": is_parameterized,
        "parameter_entity_set": parameter_entity_set,
        "results_navigation_property": results_navigation_property or ("Results" if is_parameterized else None),
        "key_properties": key_properties,
        "parameters": parameters,
        "required_filters": required_filters,
        "dimensions": dimensions,
        "measures": measures,
        "other_properties": other_properties,
        "navigation_properties": resolved_navs,
        "raw_annotations": raw_model_annotations,
    }
