"""
Source metadata adapters for SAP Dashboard Intelligence Agent.

Adapters are intentionally decoupled by source platform:
- `datasphere_sample_adapter`: SAP Datasphere Analytical Model (OData EDMX XML sample mode)
- `s4hana_cds_adapter`: Future SAP S/4HANA CDS View adapter (placeholder interface)
"""

from adapters.base import (
    MetadataAdapter,
    RawFieldMetadata,
    ModelRelationship,
    ExtractedModelMetadata,
)
from adapters.datasphere_sample_adapter import DatasphereSampleAdapter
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
    "DatasphereSampleAdapter",
    "S4HanaCdsAdapter",
    "CDSConsumptionViewAdapter",
    "CDSMetadataExtractionService",
]
