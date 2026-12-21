"""
Base interfaces and normalized metadata structures shared across all source adapters.
"""

from __future__ import annotations
from abc import ABC, abstractmethod
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


class RawFieldMetadata(BaseModel):
    """Normalized extracted metadata for one field before classification."""
    technical_name: str
    label: str
    description: Optional[str] = None
    data_type: str
    edm_type: Optional[str] = None
    nullable: bool = True
    is_key: bool = False
    is_hidden: bool = False
    max_length: Optional[int] = None
    precision: Optional[int] = None
    scale: Optional[int] = None
    aggregation: Optional[str] = None          # e.g. SUM, AVG, MIN, MAX, LAST, FIRST, COUNT, COUNT_DISTINCT, FORMULA, NONE
    aggregatable: Optional[bool] = None
    unit: Optional[str] = None                 # literal unit/currency symbol if specified (e.g. "%", "DAY")
    unit_field: Optional[str] = None           # referenced unit-of-measure field name (Measures.Unit)
    currency_field: Optional[str] = None       # referenced currency field name (Measures.ISOCurrency)
    text_field: Optional[str] = None           # referenced descriptive text field name (Common.Text)
    semantic_object: Optional[str] = None      # Common.SemanticObject if annotated
    annotations: Dict[str, Any] = Field(default_factory=dict)
    position: int = 0
    entity_set: Optional[str] = None
    source_relationship: Optional[str] = None


class ModelRelationship(BaseModel):
    """Association / navigation relationship extracted from model metadata."""
    name: str
    source_entity: str
    source_field: str
    target_entity: str
    target_field: str
    cardinality: str = "N:1"
    description: Optional[str] = None


class ModelSummary(BaseModel):
    """Lightweight catalog entry for frontend model selection."""
    model_id: str
    space_id: str
    display_name: str
    description: Optional[str] = None
    source_type: str
    is_sample: bool = True
    field_count: Optional[int] = None
    relationship_count: Optional[int] = None


class ExtractedModelMetadata(BaseModel):
    """Complete extracted metadata package produced by any MetadataAdapter."""
    model_id: str
    space_id: str
    display_name: str
    description: Optional[str] = None
    source_type: str                           # e.g. "datasphere_sample_am", "s4hana_cds"
    is_sample: bool = True
    entity_name: str
    odata_version: Optional[str] = None
    namespace: Optional[str] = None
    fields: List[RawFieldMetadata] = Field(default_factory=list)
    relationships: List[ModelRelationship] = Field(default_factory=list)
    model_annotations: Dict[str, Any] = Field(default_factory=dict)
    extraction_warnings: List[str] = Field(default_factory=list)


class MetadataAdapter(ABC):
    """Abstract adapter contract separating source ingestion from analysis logic."""

    source_type: str

    @abstractmethod
    def list_models(self) -> List[ModelSummary]:
        """Return available analytical models exposed by this source."""

    @abstractmethod
    def extract_metadata(self, model_id: str, space_id: Optional[str] = None) -> ExtractedModelMetadata:
        """Extract complete structured metadata (fields, annotations, relationships)."""
