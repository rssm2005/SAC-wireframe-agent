"""
Source metadata adapters for SAP S/4HANA CDS Views (via SAP ADT).
"""

from adapters.base import (
    MetadataAdapter,
    RawFieldMetadata,
    ModelRelationship,
    ExtractedModelMetadata,
)
from adapters.s4hana_cds_adapter import (
    S4HanaCdsAdapter,
    CDSConsumptionViewAdapter,
    CDSMetadataExtractionService,
)

__all__ = [
    "MetadataAdapter",
    "RawFieldMetadata",
    "ModelRelationship",
    "ExtractedModelMetadata",
    "S4HanaCdsAdapter",
    "CDSConsumptionViewAdapter",
    "CDSMetadataExtractionService",
]
