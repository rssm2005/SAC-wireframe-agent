"""Unit tests for app.adt_client."""

from app.adt_client import (
    _parse_adt_datapreview_xml,
    _parse_adt_properties_xml,
    build_freestyle_sql,
)


def test_parse_adt_properties_xml_namespace_aware():
    xml = b"""<?xml version="1.0" encoding="UTF-8"?>
    <ddl:ddlSource xmlns:ddl="http://www.sap.com/adt/ddic/ddlsources"
                   xmlns:adtcore="http://www.sap.com/adt/core"
                   adtcore:description="Sales Order Query"
                   adtcore:responsible="RAVITEJAS"
                   adtcore:changedAt="2026-12-20T10:15:00Z">
      <adtcore:packageRef adtcore:name="Z_ANALYTICS"/>
    </ddl:ddlSource>
    """
    props = _parse_adt_properties_xml(xml)
    assert props["description"] == "Sales Order Query"
    assert props["responsible"] == "RAVITEJAS"
    assert props["changedOn"] == "2026-12-20T10:15:00Z"
    assert props["package"] == "Z_ANALYTICS"


def test_parse_adt_datapreview_xml_namespace_attrs_and_20_row_cap():
    data_elems = "".join(f"<dataPreview:data>V{i}</dataPreview:data>" for i in range(25))
    num_elems = "".join(f"<dataPreview:data>{i * 10}</dataPreview:data>" for i in range(25))
    xml = f"""<?xml version="1.0" encoding="UTF-8"?>
    <dataPreview:tableData xmlns:dataPreview="http://www.sap.com/adt/dataPreview">
      <dataPreview:totalRows>150</dataPreview:totalRows>
      <dataPreview:columns>
        <dataPreview:metadata dataPreview:name="BUKRS" dataPreview:description="Company Code" dataPreview:type="CHAR"/>
        <dataPreview:dataSet>{data_elems}</dataPreview:dataSet>
      </dataPreview:columns>
      <dataPreview:columns>
        <dataPreview:metadata dataPreview:name="NETWR" dataPreview:description="Net Amount" dataPreview:type="CURR"/>
        <dataPreview:dataSet>{num_elems}</dataPreview:dataSet>
      </dataPreview:columns>
    </dataPreview:tableData>
    """.encode("utf-8")

    parsed = _parse_adt_datapreview_xml(xml, url="https://sap/dp", max_rows=20)
    assert parsed["url"] == "https://sap/dp"
    assert parsed["totalRows"] == 150
    assert parsed["rowCount"] == 20
    assert len(parsed["rows"]) == 20
    assert parsed["columns"][0]["name"] == "BUKRS"
    assert parsed["columns"][0]["description"] == "Company Code"
    assert parsed["rows"][0] == {"BUKRS": "V0", "NETWR": "0"}
    assert parsed["rows"][19] == {"BUKRS": "V19", "NETWR": "190"}


def test_build_freestyle_sql_spaces_and_dats_conversion():
    sql = build_freestyle_sql(
        "z_c_sales",
        params={"P_KeyDate": "2026-12-21", "P_Note": "O'Reilly"},
        param_types={"P_KeyDate": "abap.dats", "P_Note": "abap.char(20)"},
    )
    assert sql == "SELECT * FROM Z_C_SALES( P_KeyDate = '20261221', P_Note = 'O''Reilly' )"
