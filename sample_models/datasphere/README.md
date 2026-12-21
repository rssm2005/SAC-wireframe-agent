# Sample SAP Datasphere Analytical Models

Drop additional OData v4 EDMX (`$metadata`) XML files in this directory to expose them automatically in Demo Mode (`GET /api/v1/demo/models`).

No measures, dimensions, KPI definitions, or chart recommendations are hardcoded in the backend — every model is parsed and classified dynamically from its XML schema, annotations, data types, aggregation metadata, units/currencies, and relationships.
