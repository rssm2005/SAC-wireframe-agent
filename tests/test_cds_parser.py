"""Unit tests for app.cds_parser."""

from app.cds_parser import parse_cds_ddl, strip_comments


def test_strip_comments_preserves_strings_and_annotations():
    ddl = """
    // Line comment
    @EndUserText.label: 'Test // not a comment /* still string */'
    /* Multi-line
       comment */
    define view Z_TEST as select from I_TEST {
        key Id // inline comment
    }
    """
    cleaned = strip_comments(ddl)
    assert "Line comment" not in cleaned
    assert "Multi-line" not in cleaned
    assert "inline comment" not in cleaned
    assert "'Test // not a comment /* still string */'" in cleaned
    assert "@EndUserText.label:" in cleaned


def test_parse_analytical_query_with_parameters_and_classifications():
    ddl = """
    @EndUserText.label: 'Sales Order Query'
    @Analytics.query: true
    define transient view Z_C_SALES_QUERY
      with parameters
        @Environment.systemField: #SYSTEM_DATE
        @EndUserText.label: 'Key Date'
        P_KeyDate : abap.dats,
        @EndUserText.label: 'Company Code'
        P_CompanyCode : bukrs
      as select from I_SalesOrderCube( P_KeyDate: $parameters.P_KeyDate )
    {
      @Consumption.hidden: true
      SalesOrderUUID,

      @Consumption.filter: { selectionType: #SINGLE, multipleSelections: true, mandatory: false }
      @AnalyticsDetails.query: { axis: #ROWS, display: #KEY_TEXT }
      key CompanyCode,

      @EndUserText.label: 'Order Tier'
      case
        when NetAmount > 1000 then 'High'
        else 'Standard'
      end as OrderTier,

      @Semantics.amount.currencyCode: 'TransactionCurrency'
      @Aggregation.default: #SUM
      cast( NetAmount as abap.curr(15,2) ) as NetAmount,

      @AnalyticsDetails.query.formula: 'NetAmount * 0.1'
      @AnalyticsDetails.query.decimals: 2
      @EndUserText.label: 'Estimated Tax'
      1 as EstimatedTax
    }
    """
    res = parse_cds_ddl(ddl)
    assert res["view"] == "Z_C_SALES_QUERY"
    assert res["label"] == "Sales Order Query"
    assert res["isAnalyticalQuery"] is True
    assert res["sourceView"] == "I_SalesOrderCube"
    assert "P_KeyDate" in (res["sourceParameters"] or "")
    assert res["warnings"] == []

    assert len(res["parameters"]) == 2
    assert res["parameters"][0]["name"] == "P_KeyDate"
    assert res["parameters"][0]["systemField"] == "#SYSTEM_DATE"
    assert res["parameters"][0]["type"] == "abap.dats"

    assert len(res["hiddenElements"]) == 1
    assert res["hiddenElements"][0]["name"] == "SalesOrderUUID"

    assert len(res["filters"]) == 1
    assert res["filters"][0]["name"] == "CompanyCode"
    assert res["filters"][0]["selectionType"] == "#SINGLE"
    assert res["filters"][0]["multipleSelections"] is True
    assert res["filters"][0]["mandatory"] is False

    dim_names = [d["name"] for d in res["dimensions"]]
    assert "CompanyCode" in dim_names
    assert "OrderTier" in dim_names
    cc_dim = next(d for d in res["dimensions"] if d["name"] == "CompanyCode")
    assert cc_dim["key"] is True
    assert cc_dim["axis"] == "#ROWS"
    assert cc_dim["display"] == "#KEY_TEXT"

    assert len(res["measures"]) == 1
    assert res["measures"][0]["name"] == "NetAmount"
    assert res["measures"][0]["currencyCode"] == "TransactionCurrency"
    assert res["measures"][0]["aggregation"] == "#SUM"
    assert "cast(" in res["measures"][0]["expression"]

    assert len(res["calculatedKpis"]) == 1
    assert res["calculatedKpis"][0]["name"] == "EstimatedTax"
    assert res["calculatedKpis"][0]["formula"] == "NetAmount * 0.1"
    assert res["calculatedKpis"][0]["decimals"] == 2
