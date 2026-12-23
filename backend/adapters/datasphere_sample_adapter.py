"""
SAP Datasphere Sample Analytical Model Adapter.

Parses genuine OData v4 EDMX ($metadata) XML files stored locally under
`sample_models/datasphere/` so Demo Mode works end-to-end without SAP OAuth
credentials and without hardcoding any model schema, measures, or dimensions.
"""

from __future__ import annotations
import re
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from adapters.base import (
    MetadataAdapter,
    RawFieldMetadata,
    ModelRelationship,
    ModelSummary,
    ExtractedModelMetadata,
)

DEFAULT_SAMPLE_DIR = Path(__file__).resolve().parent.parent / "sample_models" / "datasphere"


def _local_name(tag: str) -> str:
    """Strip XML namespace URI from an ElementTree tag name."""
    if "}" in tag:
        return tag.split("}", 1)[1]
    return tag


def _parse_annotation_value(ann_elem: ET.Element) -> Any:
    """Extract typed value from an OData <Annotation> element."""
    if "Bool" in ann_elem.attrib:
        return ann_elem.attrib["Bool"].strip().lower() == "true"
    if "String" in ann_elem.attrib:
        return ann_elem.attrib["String"]
    if "Int" in ann_elem.attrib:
        try:
            return int(ann_elem.attrib["Int"])
        except ValueError:
            return ann_elem.attrib["Int"]
    if "Decimal" in ann_elem.attrib:
        try:
            return float(ann_elem.attrib["Decimal"])
        except ValueError:
            return ann_elem.attrib["Decimal"]
    if "Path" in ann_elem.attrib:
        return ann_elem.attrib["Path"]
    if "EnumMember" in ann_elem.attrib:
        raw_enum = ann_elem.attrib["EnumMember"]
        return raw_enum.split("/")[-1] if "/" in raw_enum else raw_enum

    # Handle simple nested <Record> or <Collection> values when present
    children = [c for c in list(ann_elem)]
    if not children:
        return True
    first = _local_name(children[0].tag)
    if first == "String":
        return children[0].text or ""
    if first == "Collection":
        items = []
        for item in children[0]:
            if _local_name(item.tag) == "String":
                items.append(item.text or "")
            elif _local_name(item.tag) == "PropertyPath":
                items.append(item.text or "")
            else:
                items.append(_parse_annotation_value(item))
        return items
    if first == "Record":
        rec: Dict[str, Any] = {}
        for pv in children[0]:
            if _local_name(pv.tag) == "PropertyValue":
                p_name = pv.attrib.get("Property", "")
                if p_name:
                    rec[p_name] = _parse_annotation_value(pv)
        return rec
    return True


def _normalize_data_type(edm_type: str) -> str:
    t = edm_type.strip()
    if t.startswith("Edm."):
        t = t[4:]
    t_lower = t.lower()
    if t_lower in ("decimal", "single", "double", "float"):
        return "decimal"
    if t_lower in ("int16", "int32", "int64", "byte", "sbyte"):
        return "integer"
    if t_lower == "date":
        return "date"
    if t_lower in ("datetime", "datetimeoffset"):
        return "datetime"
    if t_lower == "timeofday":
        return "time"
    if t_lower == "boolean":
        return "boolean"
    return t_lower or "string"


def _humanize_identifier(name: str) -> str:
    cleaned = re.sub(r"^(AM_|Z_|C_|I_|DSP_|DIM_)+", "", name, flags=re.IGNORECASE)
    cleaned = cleaned.replace("_", " ")
    cleaned = re.sub(r"([a-z0-9])([A-Z])", r"\1 \2", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned.title() if cleaned.isupper() else (cleaned or name)


class DatasphereSampleAdapter(MetadataAdapter):
    """Loads and parses local SAP Datasphere Analytical Model EDMX XML files."""

    source_type = "datasphere_sample_am"

    def __init__(self, sample_dir: Optional[Path] = None, space_id: str = "DEMO_SALES_SPACE"):
        self.sample_dir = Path(sample_dir) if sample_dir else DEFAULT_SAMPLE_DIR
        self.default_space_id = space_id

    def _discover_files(self) -> Dict[str, Path]:
        if not self.sample_dir.exists():
            return {}
        files: Dict[str, Path] = {}
        for path in sorted(self.sample_dir.glob("*.xml")):
            files[path.stem] = path
        return files

    def _parse_edmx(self, xml_path: Path, model_id: str, space_id: str) -> ExtractedModelMetadata:
        tree = ET.parse(xml_path)
        root = tree.getroot()
        warnings: List[str] = []

        odata_version = root.attrib.get("Version")
        namespace = ""
        schema_elem: Optional[ET.Element] = None

        for elem in root.iter():
            if _local_name(elem.tag) == "Schema":
                schema_elem = elem
                namespace = elem.attrib.get("Namespace", "")
                break

        if schema_elem is None:
            raise ValueError(f"EDMX file '{xml_path.name}' does not contain a <Schema> element.")

        # 1. Collect all EntityTypes and EntityContainer metadata
        entity_types: Dict[str, ET.Element] = {}
        entity_set_to_type: Dict[str, str] = {}
        container_annotations_targets: Dict[str, str] = {}

        for elem in schema_elem:
            tag = _local_name(elem.tag)
            if tag == "EntityType":
                name = elem.attrib.get("Name", "")
                if name:
                    entity_types[name] = elem
            elif tag == "EntityContainer":
                for child in elem:
                    if _local_name(child.tag) == "EntitySet":
                        es_name = child.attrib.get("Name", "")
                        et_full = child.attrib.get("EntityType", "")
                        et_name = et_full.split(".")[-1] if "." in et_full else et_full
                        if es_name and et_name:
                            entity_set_to_type[es_name] = et_name
                            container_annotations_targets[et_name] = es_name

        if not entity_types:
            raise ValueError(f"EDMX file '{xml_path.name}' defines no <EntityType> elements.")

        # 2. Collect all external <Annotations Target="..."> blocks
        entity_annotations: Dict[str, Dict[str, Any]] = {}
        property_annotations: Dict[Tuple[str, str], Dict[str, Any]] = {}

        for elem in schema_elem:
            if _local_name(elem.tag) != "Annotations":
                continue
            target = elem.attrib.get("Target", "")
            if not target:
                continue

            # Target examples: "ns.EntityType/PropName" or "ns.EntityType" or "ns.Container/EntitySet"
            if "/" in target:
                left, right = target.rsplit("/", 1)
                owner = left.split(".")[-1]
                # Map EntitySet target back to EntityType if applicable
                owner_entity = entity_set_to_type.get(owner, owner)
                if owner_entity in entity_types:
                    bucket = property_annotations.setdefault((owner_entity, right), {})
                else:
                    bucket = entity_annotations.setdefault(owner_entity, {})
            else:
                owner = target.split(".")[-1]
                owner_entity = entity_set_to_type.get(owner, owner)
                bucket = entity_annotations.setdefault(owner_entity, {})

            for ann in elem:
                if _local_name(ann.tag) != "Annotation":
                    continue
                term = ann.attrib.get("Term", "")
                if term:
                    bucket[term] = _parse_annotation_value(ann)

        # 3. Identify primary Analytical Model EntityType:
        #    Prefer EntityType explicitly annotated with Analytics.dataCategory = FACT/CUBE/AGGREGATIONLEVEL
        #    or containing the highest count of Analytics.Measure annotations / NavigationProperties.
        def _fact_score(et_name: str) -> Tuple[int, int, int, int]:
            e_ann = entity_annotations.get(et_name, {})
            et_elem = entity_types[et_name]
            cat = str(e_ann.get("Analytics.dataCategory") or e_ann.get("SAP.dataCategory") or "").upper()
            is_fact = 1 if cat in ("FACT", "CUBE", "AGGREGATIONLEVEL", "ANALYTICAL") else 0
            # Count inline + external measure annotations
            measure_count = 0
            nav_count = 0
            prop_count = 0
            for child in et_elem:
                ct = _local_name(child.tag)
                if ct == "Property":
                    prop_count += 1
                    p_name = child.attrib.get("Name", "")
                    p_ann = dict(property_annotations.get((et_name, p_name), {}))
                    for sub in child:
                        if _local_name(sub.tag) == "Annotation":
                            p_ann[sub.attrib.get("Term", "")] = _parse_annotation_value(sub)
                    if p_ann.get("Analytics.Measure") is True or str(p_ann.get("sap.aggregation-role", "")).lower() == "measure":
                        measure_count += 1
                elif ct == "NavigationProperty":
                    nav_count += 1
            return (is_fact, measure_count, nav_count, prop_count)

        primary_entity_name = max(entity_types.keys(), key=_fact_score)
        primary_entity = entity_types[primary_entity_name]
        primary_entity_anns = dict(entity_annotations.get(primary_entity_name, {}))

        # Capture inline entity-level annotations
        for child in primary_entity:
            if _local_name(child.tag) == "Annotation":
                term = child.attrib.get("Term", "")
                if term:
                    primary_entity_anns[term] = _parse_annotation_value(child)

        # 4. Extract Key properties
        key_names = set()
        for child in primary_entity:
            if _local_name(child.tag) == "Key":
                for prop_ref in child:
                    if _local_name(prop_ref.tag) == "PropertyRef":
                        kn = prop_ref.attrib.get("Name")
                        if kn:
                            key_names.add(kn)

        # 5. Extract Relationships (NavigationProperty + ReferentialConstraint)
        relationships: List[ModelRelationship] = []
        rel_by_source_field: Dict[str, str] = {}
        for child in primary_entity:
            if _local_name(child.tag) != "NavigationProperty":
                continue
            nav_name = child.attrib.get("Name", "")
            nav_type = child.attrib.get("Type", "")
            is_collection = nav_type.startswith("Collection(")
            clean_target = nav_type.replace("Collection(", "").rstrip(")")
            target_entity = clean_target.split(".")[-1] if "." in clean_target else clean_target
            cardinality = "1:N" if is_collection else "N:1"

            nav_anns: Dict[str, Any] = {}
            ref_found = False
            for sub in child:
                st = _local_name(sub.tag)
                if st == "Annotation":
                    nav_anns[sub.attrib.get("Term", "")] = _parse_annotation_value(sub)
                elif st == "ReferentialConstraint":
                    src_prop = sub.attrib.get("Property", "")
                    ref_prop = sub.attrib.get("ReferencedProperty", "")
                    if src_prop and ref_prop:
                        ref_found = True
                        relationships.append(ModelRelationship(
                            name=nav_name,
                            source_entity=primary_entity_name,
                            source_field=src_prop,
                            target_entity=target_entity,
                            target_field=ref_prop,
                            cardinality=cardinality,
                            description=nav_anns.get("Common.Label") or nav_anns.get("Common.QuickInfo")
                        ))
                        rel_by_source_field[src_prop] = target_entity
            if not ref_found and nav_name:
                warnings.append(
                    f"NavigationProperty '{nav_name}' to '{target_entity}' has no ReferentialConstraint."
                )

        # 6. Extract Properties + merge inline, external, and XML-namespace (sap:*) attributes
        fields: List[RawFieldMetadata] = []
        entity_set_name = container_annotations_targets.get(primary_entity_name, primary_entity_name)
        position = 0

        for child in primary_entity:
            if _local_name(child.tag) != "Property":
                continue
            prop_name = child.attrib.get("Name", "")
            if not prop_name:
                continue

            edm_type = child.attrib.get("Type", "Edm.String")
            nullable = child.attrib.get("Nullable", "true").lower() != "false"
            max_length = int(child.attrib["MaxLength"]) if child.attrib.get("MaxLength", "").isdigit() else None
            precision = int(child.attrib["Precision"]) if child.attrib.get("Precision", "").isdigit() else None
            scale = int(child.attrib["Scale"]) if child.attrib.get("Scale", "").isdigit() else None

            anns: Dict[str, Any] = {}
            # Capture sap:* or other prefixed XML attributes cleanly
            for attr_key, attr_val in child.attrib.items():
                if "}" in attr_key:
                    ns_uri, local = attr_key[1:].split("}", 1)
                    prefix = "sap" if "sap" in ns_uri.lower() else ns_uri.rsplit("/", 1)[-1]
                    anns[f"{prefix}:{local}"] = attr_val

            # External <Annotations Target=".../prop">
            anns.update(property_annotations.get((primary_entity_name, prop_name), {}))

            # Inline <Annotation> overrides
            for sub in child:
                if _local_name(sub.tag) == "Annotation":
                    term = sub.attrib.get("Term", "")
                    if term:
                        anns[term] = _parse_annotation_value(sub)

            label = str(
                anns.get("Common.Label")
                or anns.get("sap:label")
                or _humanize_identifier(prop_name)
            )
            description = (
                str(anns.get("Common.QuickInfo") or anns.get("Core.Description"))
                if (anns.get("Common.QuickInfo") or anns.get("Core.Description"))
                else None
            )

            # Aggregation info
            raw_agg = (
                anns.get("Aggregation.default")
                or anns.get("AnalyticsDetails.defaultAggregation")
                or anns.get("sap:aggregation-role")
            )
            aggregation = None
            if raw_agg is not None:
                raw_agg_str = str(raw_agg).strip().upper()
                if raw_agg_str in {
                    "SUM", "AVG", "AVERAGE", "MIN", "MAX", "COUNT",
                    "COUNT_DISTINCT", "COUNTDISTINCT", "LAST", "FIRST",
                    "FORMULA", "NONE", "NOP", "NOAGGREGATION"
                }:
                    aggregation = (
                        "COUNT_DISTINCT" if raw_agg_str == "COUNTDISTINCT"
                        else "AVG" if raw_agg_str == "AVERAGE"
                        else "NONE" if raw_agg_str in ("NOP", "NOAGGREGATION")
                        else raw_agg_str
                    )

            aggregatable: Optional[bool] = None
            if "Analytics.Measure" in anns:
                aggregatable = bool(anns["Analytics.Measure"])
            elif "Analytics.Dimension" in anns and anns["Analytics.Dimension"] is True:
                aggregatable = False
            elif aggregation and aggregation != "NONE":
                aggregatable = True
            elif aggregation == "NONE":
                aggregatable = False

            # Units & Currencies
            currency_field = str(anns["Measures.ISOCurrency"]) if anns.get("Measures.ISOCurrency") else None
            unit_field = str(anns["Measures.Unit"]) if anns.get("Measures.Unit") else None
            unit_literal: Optional[str] = None
            if unit_field and unit_field in ("%", "PCT", "PERCENT", "DAY", "DAYS", "HR", "HRS", "RATIO"):
                unit_literal = unit_field
                unit_field = None
            elif anns.get("sap:unit") and not unit_field and not currency_field:
                sap_u = str(anns["sap:unit"])
                if sap_u in ("%", "PCT", "DAY", "DAYS"):
                    unit_literal = sap_u
                else:
                    unit_field = sap_u

            text_field = str(anns["Common.Text"]) if anns.get("Common.Text") else None
            semantic_object = str(anns["Common.SemanticObject"]) if anns.get("Common.SemanticObject") else None
            is_hidden = bool(
                anns.get("UI.Hidden") is True
                or str(anns.get("sap:visible", "")).lower() == "false"
                or label.strip().upper().startswith("HIDDEN ")
                or prop_name.endswith("_M_base")
            )

            fields.append(RawFieldMetadata(
                technical_name=prop_name,
                label=label,
                description=description,
                data_type=_normalize_data_type(edm_type),
                edm_type=edm_type,
                nullable=nullable,
                is_key=prop_name in key_names,
                is_hidden=is_hidden,
                max_length=max_length,
                precision=precision,
                scale=scale,
                aggregation=aggregation,
                aggregatable=aggregatable,
                unit=unit_literal,
                unit_field=unit_field,
                currency_field=currency_field,
                text_field=text_field,
                semantic_object=semantic_object,
                annotations=anns,
                position=position,
                entity_set=entity_set_name,
                source_relationship=rel_by_source_field.get(prop_name),
            ))
            position += 1

        display_name = str(
            primary_entity_anns.get("Common.Label")
            or primary_entity_anns.get("sap:label")
            or _humanize_identifier(model_id)
        )
        description = (
            str(primary_entity_anns.get("Core.Description") or primary_entity_anns.get("Common.QuickInfo"))
            if (primary_entity_anns.get("Core.Description") or primary_entity_anns.get("Common.QuickInfo"))
            else None
        )
        resolved_space = str(primary_entity_anns.get("Datasphere.SpaceID") or space_id or self.default_space_id)

        return ExtractedModelMetadata(
            model_id=model_id,
            space_id=resolved_space,
            display_name=display_name,
            description=description,
            source_type=self.source_type,
            is_sample=True,
            entity_name=primary_entity_name,
            odata_version=odata_version,
            namespace=namespace,
            fields=fields,
            relationships=relationships,
            model_annotations=primary_entity_anns,
            extraction_warnings=warnings,
        )

    def list_models(self) -> List[ModelSummary]:
        summaries: List[ModelSummary] = []
        for model_id, xml_path in self._discover_files().items():
            try:
                extracted = self._parse_edmx(xml_path, model_id=model_id, space_id=self.default_space_id)
                summaries.append(ModelSummary(
                    model_id=extracted.model_id,
                    space_id=extracted.space_id,
                    display_name=extracted.display_name,
                    description=extracted.description,
                    source_type=extracted.source_type,
                    is_sample=True,
                    field_count=len(extracted.fields),
                    relationship_count=len(extracted.relationships),
                ))
            except Exception as exc:
                summaries.append(ModelSummary(
                    model_id=model_id,
                    space_id=self.default_space_id,
                    display_name=f"{_humanize_identifier(model_id)} (Invalid XML)",
                    description=str(exc),
                    source_type=self.source_type,
                    is_sample=True,
                ))
        return summaries

    def extract_metadata(self, model_id: str, space_id: Optional[str] = None) -> ExtractedModelMetadata:
        files = self._discover_files()
        if model_id not in files:
            available = ", ".join(sorted(files.keys())) or "none"
            raise FileNotFoundError(
                f"Sample Datasphere model '{model_id}' not found. Available sample models: {available}"
            )
        return self._parse_edmx(
            files[model_id],
            model_id=model_id,
            space_id=space_id or self.default_space_id,
        )
