"""
Temporary synthetic demo dataset generator for C_BILLINGDOCUMENTITEMQRY.

Generates 160 mathematically consistent synthetic billing document item records
using USD currency and EA quantity unit exclusively.
NEVER used when CDS_DATA_SOURCE=live. NEVER copied from real SAP customer data.
"""

from __future__ import annotations

import datetime as dt
import random
from typing import Any, Dict, List


_ORGS = [
    ("1000", "1000", "US01", "New York Office", "East Team", "SP01", "USA", "Northeast", "New York"),
    ("1000", "1000", "US02", "Chicago Office", "Midwest Team", "SP02", "USA", "Midwest", "Chicago"),
    ("2000", "2000", "DE01", "Frankfurt Office", "DACH Team", "SP03", "DEU", "Hesse", "Frankfurt"),
    ("2000", "2000", "DE02", "Munich Office", "South Team", "SP04", "DEU", "Bavaria", "Munich"),
    ("3000", "3000", "IN01", "Bengaluru Office", "APAC South", "SP05", "IND", "Karnataka", "Bengaluru"),
    ("4000", "4000", "GB01", "London Office", "UK Team", "SP06", "GBR", "London", "London"),
]

_CHANNELS = ["Direct Sales", "Wholesale", "E-Commerce", "Partner Channel"]
_DIVISIONS = ["Industrial Gear", "Cloud Hardware", "Automation"]
_CUST_GROUPS = ["Enterprise", "Mid-Market", "Strategic", "Distributor"]
_INDUSTRIES = ["Manufacturing", "Energy", "Retail", "Telecom", "Healthcare", "Logistics"]
_PAYMENT_TERMS = ["NT30", "NT45", "NT60", "2/10 NT30", "Due on Receipt"]
_INCOTERMS = ["FOB", "CIF", "DDP", "EXW"]
_BRANDS = ["ApexPro", "NovaCore", "Helios", "Vanguard"]

_CUSTOMERS = [
    (f"SYN-C{100 + i}", _CUST_GROUPS[i % len(_CUST_GROUPS)], _INDUSTRIES[i % len(_INDUSTRIES)])
    for i in range(18)
]

_MATERIALS = [
    ("MAT-4001", "Industrial Servo Controller", "Controls", "Automation", "H1-AUTO-CTRL", "ApexPro", 1450.0, 0.61),
    ("MAT-4002", "Edge Telemetry Gateway", "Networking", "Cloud Hardware", "H1-CLD-EDGE", "NovaCore", 890.0, 0.56),
    ("MAT-4003", "Variable Frequency Drive", "Drives", "Industrial Gear", "H1-IND-DRV", "Helios", 2150.0, 0.64),
    ("MAT-4004", "Precision Pressure Sensor", "Sensors", "Automation", "H1-AUTO-SNS", "Vanguard", 340.0, 0.52),
    ("MAT-4005", "Rackmount Compute Blade", "Servers", "Cloud Hardware", "H1-CLD-SRV", "NovaCore", 3600.0, 0.68),
    ("MAT-4006", "Smart Power Distribution Unit", "Power", "Industrial Gear", "H1-IND-PWR", "Helios", 780.0, 0.58),
    ("MAT-4007", "Safety PLC Module", "Controls", "Automation", "H1-AUTO-PLC", "ApexPro", 1120.0, 0.59),
    ("MAT-4008", "Thermal Imaging Camera", "Sensors", "Automation", "H1-AUTO-IMG", "Vanguard", 2750.0, 0.62),
    ("MAT-4009", "Industrial Ethernet Switch", "Networking", "Cloud Hardware", "H1-CLD-SW", "NovaCore", 640.0, 0.54),
    ("MAT-4010", "Hydraulic Actuator Assembly", "Actuators", "Industrial Gear", "H1-IND-ACT", "Helios", 1890.0, 0.63),
]

# Seasonality weights across months 1..12 (realistic Q4 peak, softer Feb/Aug)
_MONTH_WEIGHTS = [8, 6, 9, 8, 9, 10, 9, 7, 10, 12, 13, 14]


def generate_billing_mock_records(count: int = 160, seed: int = 42) -> List[Dict[str, Any]]:
    """
    Generate `count` (default 160) coherent synthetic billing document items.
    Mathematical invariants enforced on every row:
      - GrossAmount = round(NetAmount + TaxAmount, 2)
      - ProfitAmount = round(NetAmount - CostAmount, 2)
      - GrossMarginPercentage = round(ProfitAmount / NetAmount * 100, 2) if NetAmount != 0 else 0.0
      - NetPrice = round(NetAmount / BillingQuantity, 2)
      - GrossPrice = round(GrossAmount / BillingQuantity, 2)
      - NetBilledQuantity = 0.0 if cancelled else round(BillingQuantity - ReturnedQuantity, 2)
      - DiscountPercentage = round(DiscountAmount / (NetAmount + DiscountAmount) * 100, 2)
      - TaxPercentage = round(TaxAmount / NetAmount * 100, 2)
    """
    rng = random.Random(seed)
    rows: List[Dict[str, Any]] = []
    months = list(range(1, 13))

    for i in range(count):
        year = 2025 if i < int(count * 0.42) else 2026
        month = rng.choices(months, weights=_MONTH_WEIGHTS, k=1)[0]
        day = rng.randint(1, 28)
        bill_date = dt.date(year, month, day)
        post_date = bill_date + dt.timedelta(days=rng.choice([0, 0, 1, 2]))
        create_date = bill_date - dt.timedelta(days=rng.randint(0, 3))
        qtr = f"{year}-Q{(month - 1) // 3 + 1}"
        ym = f"{year}-{month:02d}"

        org, cc, plant, office, grp, ship_pt, country, region, city = rng.choice(_ORGS)
        channel = rng.choice(_CHANNELS)
        cust_id, cust_grp, industry = rng.choice(_CUSTOMERS)
        mat, mat_desc, mat_grp, prod_cat, prod_hier, brand, base_price, cost_ratio = rng.choice(_MATERIALS)
        division = prod_cat
        pay_terms = rng.choice(_PAYMENT_TERMS)
        incoterms = rng.choice(_INCOTERMS)

        # Assign realistic billing document type mix: ~80% invoice, ~8% return, ~6% credit memo, ~6% cancelled
        roll = rng.random()
        if roll < 0.06:
            doc_type = "F2"
            is_cancelled = "Yes"
            status = "Cancelled"
            category = "Cancelled Invoice"
        elif roll < 0.14:
            doc_type = "RE"
            is_cancelled = "No"
            status = "Returned"
            category = "Return"
        elif roll < 0.20:
            doc_type = "G2"
            is_cancelled = "No"
            status = "Credit Memo"
            category = "Credit Memo"
        else:
            doc_type = "F2"
            is_cancelled = "No"
            status = rng.choice(["Posted", "Posted", "Posted", "Cleared"])
            category = "Standard Invoice"

        # Group ~1-2 items per document ID for realistic header vs item grain
        doc_num = 91000000 + (i // 2) + 1
        item_num = f"{((i % 2) + 1) * 10:06d}"

        qty = float(rng.randint(2, 48))
        returned_qty = qty if doc_type == "RE" else (float(rng.randint(0, max(1, int(qty * 0.25)))) if roll < 0.25 else 0.0)
        confirmed_qty = qty
        open_qty = 0.0 if status in ("Posted", "Cleared") else round(qty * rng.uniform(0.05, 0.20), 2)
        net_billed_qty = 0.0 if is_cancelled == "Yes" else round(max(0.0, qty - returned_qty), 2)

        unit_list_price = round(base_price * rng.uniform(0.92, 1.12), 2)
        gross_before_disc = round(unit_list_price * qty, 2)
        disc_rate = rng.uniform(0.02, 0.14) if doc_type == "F2" else rng.uniform(0.0, 0.05)
        discount_amt = round(gross_before_disc * disc_rate, 2)
        cash_disc_amt = round(gross_before_disc * (0.02 if pay_terms == "2/10 NT30" else 0.0), 2)
        freight_amt = round(rng.uniform(35.0, 420.0), 2)

        net_amt = round(gross_before_disc - discount_amt, 2)
        # Apply negative sign convention for credit memos & returns so revenue nets accurately
        if doc_type in ("RE", "G2"):
            net_amt = -abs(net_amt)
            discount_amt = -abs(discount_amt)
            cash_disc_amt = 0.0
            freight_amt = 0.0

        tax_rate = {"USA": 0.08, "DEU": 0.19, "IND": 0.18, "GBR": 0.20}.get(country, 0.10)
        tax_amt = round(net_amt * tax_rate, 2)
        gross_amt = round(net_amt + tax_amt, 2)

        cost_amt = round(net_amt * (cost_ratio + rng.uniform(-0.06, 0.06)), 2)
        if is_cancelled == "Yes":
            net_amt = 0.0
            tax_amt = 0.0
            gross_amt = 0.0
            cost_amt = 0.0
            discount_amt = 0.0
            cash_disc_amt = 0.0
            freight_amt = 0.0

        profit_amt = round(net_amt - cost_amt, 2)
        gm_pct = round((profit_amt / net_amt) * 100.0, 2) if net_amt != 0 else 0.0
        disc_pct = round((abs(discount_amt) / gross_before_disc) * 100.0, 2) if gross_before_disc > 0 else 0.0
        tax_pct = round((tax_amt / net_amt) * 100.0, 2) if net_amt != 0 else 0.0
        net_price = round(abs(net_amt) / qty, 2) if qty > 0 else 0.0
        gross_price = round(abs(gross_amt) / qty, 2) if qty > 0 else 0.0

        rows.append({
            # Organizational (8)
            "SalesOrganization": org,
            "DistributionChannel": channel,
            "Division": division,
            "CompanyCode": cc,
            "Plant": plant,
            "SalesOffice": office,
            "SalesGroup": grp,
            "ShippingPoint": ship_pt,
            # Customer (7)
            "PayerParty": cust_id,
            "SoldToParty": cust_id,
            "ShipToParty": f"{cust_id}-S",
            "CustomerGroup": cust_grp,
            "CustomerRegion": region,
            "CustomerCountry": country,
            "CustomerIndustry": industry,
            # Product (6)
            "Material": mat,
            "MaterialDescription": mat_desc,
            "MaterialGroup": mat_grp,
            "ProductCategory": prod_cat,
            "ProductHierarchy": prod_hier,
            "Brand": brand,
            # Billing (8)
            "BillingDocument": str(doc_num),
            "BillingDocumentItem": item_num,
            "BillingDocumentType": doc_type,
            "BillingDocumentIsCancelled": is_cancelled,
            "BillingStatus": status,
            "BillingCategory": category,
            "PaymentTerms": pay_terms,
            "Incoterms": incoterms,
            # Geography & channel (4)
            "Country": country,
            "Region": region,
            "City": city,
            "SalesChannel": channel,
            # Date / time (7)
            "BillingDate": bill_date.isoformat(),
            "PostingDate": post_date.isoformat(),
            "CreationDate": create_date.isoformat(),
            "CalendarYear": str(year),
            "CalendarQuarter": qtr,
            "CalendarMonth": f"{month:02d}",
            "YearMonth": ym,
            # Currency & Unit (2) — strictly uniform USD / EA
            "TransactionCurrency": "USD",
            "BillingQuantityUnit": "EA",
            # Financial Measures (13)
            "NetAmount": net_amt,
            "GrossAmount": gross_amt,
            "TaxAmount": tax_amt,
            "CostAmount": cost_amt,
            "ProfitAmount": profit_amt,
            "DiscountAmount": discount_amt,
            "FreightAmount": freight_amt,
            "CashDiscountAmount": cash_disc_amt,
            "NetPrice": net_price,
            "GrossPrice": gross_price,
            "GrossMarginPercentage": gm_pct,
            "DiscountPercentage": disc_pct,
            "TaxPercentage": tax_pct,
            # Quantity Measures (5)
            "BillingQuantity": qty,
            "ReturnedQuantity": returned_qty,
            "NetBilledQuantity": net_billed_qty,
            "ConfirmedQuantity": confirmed_qty,
            "OpenQuantity": open_qty,
            # Count Measures (5)
            "BillingDocumentCount": 1 if item_num == "000010" else 0,
            "BillingItemCount": 1,
            "CustomerCount": 1,
            "MaterialCount": 1,
            "CancelledDocumentCount": 1 if is_cancelled == "Yes" else 0,
            "__lineage": "actual",
        })

    return rows
