"""SAP Analytical Model Metadata & Sample Data (CDS OData V2) connector."""

from cds_connector.client import SAPCDSClient, SAPODataError, sap_cds_client
from cds_connector.edmx_parser import (
    EntitySetNotFoundError,
    list_entity_sets,
    parse_model_metadata,
)

__all__ = [
    "SAPCDSClient",
    "SAPODataError",
    "sap_cds_client",
    "EntitySetNotFoundError",
    "list_entity_sets",
    "parse_model_metadata",
]
