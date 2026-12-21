import random
from typing import List, Dict, Any
from utils.models import FieldMetadata


def generate_fallback_from_metadata(fields: List[FieldMetadata], num_rows: int = 10) -> List[Dict[str, Any]]:
    """
    Generates realistic synthetic rows directly from metadata schema when live data
    cannot be fetched (e.g. HTTP 500 error or analytical engine failure).
    """
    if not fields:
        return []

    dim_pools = {}
    time_pool = [
        "2024-01-15", "2024-02-18", "2024-03-22", "2024-04-10", "2024-05-14",
        "2024-06-20", "2024-07-25", "2024-08-19", "2024-09-30", "2024-10-15"
    ]

    for f in fields:
        name_lower = f.technical_name.lower()
        if f.sample_values:
            dim_pools[f.technical_name] = f.sample_values
        elif any(k in name_lower for k in ["currency", "waers"]):
            dim_pools[f.technical_name] = ["USD", "EUR"]
        elif any(k in name_lower for k in ["unit", "meins", "uom"]):
            dim_pools[f.technical_name] = ["PC", "EA"]
        elif any(k in name_lower for k in ["company", "bukrs"]):
            dim_pools[f.technical_name] = ["1710", "1010"]
        elif any(k in name_lower for k in ["plant", "werks"]):
            dim_pools[f.technical_name] = ["1710", "1010", "1020"]
        elif any(k in name_lower for k in ["channel", "vtweg"]):
            dim_pools[f.technical_name] = ["10", "20"]
        elif any(k in name_lower for k in ["division", "spart"]):
            dim_pools[f.technical_name] = ["00", "01"]
        elif any(k in name_lower for k in ["country", "land1"]):
            dim_pools[f.technical_name] = ["US", "DE", "UK", "JP"]
        elif any(k in name_lower for k in ["region", "regio"]):
            dim_pools[f.technical_name] = ["North", "South", "East", "West"]
        elif any(k in name_lower for k in ["customer", "partner", "soldto", "kunnr"]):
            dim_pools[f.technical_name] = ["Apex Canyon Healthcare", "Noble Central Electronics", "Vertex Atlantic Healthcare", "Global Partner Direct"]
        elif any(k in name_lower for k in ["fullname", "name"]):
            dim_pools[f.technical_name] = ["John Doe", "Sarah Connor", "Michael Scott", "Elena Rostova"]
        elif any(k in name_lower for k in ["material", "product", "matnr"]):
            dim_pools[f.technical_name] = ["Router", "Packaging Tape", "Machine Frame", "Steel Beam"]
        elif any(k in name_lower for k in ["status"]):
            dim_pools[f.technical_name] = ["Normal", "Critical", "Pending", "Breach"]
        else:
            label = f.name or f.technical_name
            dim_pools[f.technical_name] = [f"{label} A", f"{label} B", f"{label} C"]

    rows = []
    for i in range(num_rows):
        row = {}
        for f in fields:
            tech = f.technical_name
            name_lower = tech.lower()
            role_val = f.role.value if hasattr(f.role, "value") else str(f.role)
            data_type = (f.data_type or "string").lower()

            if role_val == "measure" or data_type in ("decimal", "double", "float"):
                if any(k in name_lower for k in ["qty", "quantity", "count", "items"]) or data_type in ("int", "integer", "int32", "int64"):
                    row[tech] = random.randint(10, 250)
                elif any(k in name_lower for k in ["days", "due", "payment", "threshold"]):
                    row[tech] = random.randint(15, 60)
                elif any(k in name_lower for k in ["%", "ratio", "rate", "percent", "margin_pct"]):
                    row[tech] = round(random.uniform(5.0, 35.0), 2)
                elif any(k in name_lower for k in ["tax"]):
                    row[tech] = round(random.uniform(100.0, 1500.0), 2)
                elif any(k in name_lower for k in ["cost"]):
                    row[tech] = round(random.uniform(2000.0, 25000.0), 2)
                elif any(k in name_lower for k in ["margin"]):
                    row[tech] = round(random.uniform(1000.0, 15000.0), 2)
                elif any(k in name_lower for k in ["amount", "revenue", "sales", "net"]):
                    row[tech] = round(random.uniform(5000.0, 45000.0), 2)
                else:
                    row[tech] = round(random.uniform(100.0, 5000.0), 2)
            elif role_val == "time" or any(k in name_lower for k in ["date", "time", "month", "year"]) or data_type in ("date", "timestamp"):
                if "year" in name_lower and "month" not in name_lower and "date" not in name_lower:
                    row[tech] = 2024
                elif "month" in name_lower and "year" not in name_lower and "date" not in name_lower:
                    row[tech] = (i % 12) + 1
                elif "yearmonth" in name_lower:
                    row[tech] = f"2024-{(i % 12) + 1}"
                else:
                    row[tech] = time_pool[i % len(time_pool)]
            elif any(k in name_lower for k in ["order", "document", "id", "number", "po", "so", "bill"]) and not any(k in name_lower for k in ["type", "unit", "status"]):
                base_id = 5000000010 if ("order" in name_lower or "so" in name_lower) else (1900000001 if "account" in name_lower else (9000000001 if "bill" in name_lower else 1000000000))
                row[tech] = base_id + i
            elif data_type in ("int", "integer", "int32", "int64"):
                row[tech] = random.randint(10, 500)
            else:
                pool = dim_pools.get(tech, [f"{tech}_{i%3}"])
                row[tech] = pool[i % len(pool)]

        rows.append(row)
    return rows


def generate_mock_dataset(fields: List[FieldMetadata], live_data: List[Dict[str, Any]] = None, num_rows: int = 50) -> List[Dict[str, Any]]:
    """
    Generates a realistic mock dataset based on the distribution and values of a live data sample.
    If live_data is missing, falls back to metadata-driven synthesis.
    """
    if not live_data:
        return generate_fallback_from_metadata(fields, num_rows=num_rows)

    dataset = []
    dimension_values = {}
    measure_ranges = {}

    for f in fields:
        field_name = f.technical_name
        values_in_sample = [row.get(field_name) for row in live_data if row.get(field_name) is not None]

        if f.role.value in ("dimension", "time"):
            dimension_values[field_name] = list(set(values_in_sample)) if values_in_sample else [f"Mock {field_name} A", f"Mock {field_name} B"]
        elif f.role.value == "measure":
            numeric_vals = []
            for v in values_in_sample:
                try:
                    numeric_vals.append(float(v))
                except (ValueError, TypeError):
                    pass
            if numeric_vals:
                measure_ranges[field_name] = (min(numeric_vals), max(numeric_vals))
            else:
                measure_ranges[field_name] = (10.0, 1000.0)

    for real_row in live_data[:10]:
        row = {}
        for f in fields:
            field_name = f.technical_name
            if real_row.get(field_name) is not None:
                val = real_row[field_name]
                if f.role.value == "measure":
                    try:
                        val = float(val)
                    except Exception:
                        val = 0.0
                row[field_name] = val
            else:
                if f.role.value in ("dimension", "time"):
                    row[field_name] = random.choice(dimension_values[field_name])
                elif f.role.value == "measure":
                    min_val, max_val = measure_ranges[field_name]
                    variance = max((max_val - min_val) * 0.2, 10)
                    val = random.uniform(max(0, min_val - variance), max_val + variance)
                    row[field_name] = round(val, 2)
        dataset.append(row)

    remaining_rows = max(0, num_rows - len(dataset))
    for _ in range(remaining_rows):
        row = {}
        for f in fields:
            field_name = f.technical_name
            if f.role.value in ("dimension", "time"):
                row[field_name] = random.choice(dimension_values[field_name])
            elif f.role.value == "measure":
                min_val, max_val = measure_ranges[field_name]
                variance = max((max_val - min_val) * 0.2, 10)
                val = random.uniform(max(0, min_val - variance), max_val + variance)
                row[field_name] = round(val, 2)
        dataset.append(row)

    return dataset


def generate_simulated_preview(classified_model: Any, num_rows: int = 250, seed: int = 42) -> List[Dict[str, Any]]:
    """
    Generate realistic, statistically varied locally simulated records strictly
    for UI data preview and client-side SAC dashboard cross-filtering.

    IMPORTANT: Output from this function MUST NEVER be included in LLM prompts,
    logs, or error messages. Uses generic metadata properties (role,
    dimension_category, semantic_type, data_type, additivity, unit/currency
    bindings) so it works on any analytical model without hardcoded schemas.
    """
    rng = random.Random(seed)
    fields = [f for f in classified_model.fields if not getattr(f, "is_hidden", False)]
    if not fields:
        return []

    # Differentiated geography master pairings with realistic tax rates
    geo_pairs = [
        ("US", "North America", 0.08, 0.28),
        ("CA", "North America", 0.11, 0.09),
        ("DE", "EMEA", 0.19, 0.22),
        ("GB", "EMEA", 0.20, 0.10),
        ("FR", "EMEA", 0.20, 0.08),
        ("IN", "APAC", 0.18, 0.12),
        ("JP", "APAC", 0.10, 0.06),
        ("AU", "APAC", 0.10, 0.05),
    ]
    geo_weights = [g[3] for g in geo_pairs]

    # Differentiated sales organization performance profiles (org_code, company_code, revenue_multiplier, weight)
    org_profiles = [
        ("1710", "1710", 1.30, 0.34),
        ("1000", "1010", 1.09, 0.28),
        ("2000", "2010", 0.88, 0.22),
        ("3000", "1710", 0.72, 0.16),
    ]
    org_weights = [o[3] for o in org_profiles]

    # Channel profiles: (name, weight, disc_offset_pp, qty_factor)
    channel_profiles = [
        ("Wholesale", 0.52, 1.2, 1.15),
        ("Direct", 0.34, 0.0, 0.95),
        ("E-Commerce", 0.14, -2.0, 0.65),
    ]
    channel_weights = [c[1] for c in channel_profiles]

    # Expanded product catalog (14 SKUs across 4 categories) with varied unit prices & COGS margin profiles
    product_profiles = [
        ("PRD-1001", "Industrial Sensors", 420.0, 0.57, 0.11),
        ("PRD-1002", "Industrial Sensors", 560.0, 0.54, 0.09),
        ("PRD-1005", "Industrial Sensors", 740.0, 0.52, 0.06),
        ("PRD-1008", "Industrial Sensors", 315.0, 0.60, 0.05),
        ("PRD-2001", "Control Modules", 920.0, 0.61, 0.10),
        ("PRD-2004", "Control Modules", 1180.0, 0.59, 0.08),
        ("PRD-2007", "Control Modules", 1450.0, 0.56, 0.05),
        ("PRD-3010", "Hydraulic Valves", 680.0, 0.66, 0.09),
        ("PRD-3012", "Hydraulic Valves", 510.0, 0.68, 0.07),
        ("PRD-3015", "Hydraulic Valves", 830.0, 0.64, 0.06),
        ("PRD-4005", "Power Supplies", 340.0, 0.72, 0.08),
        ("PRD-4009", "Power Supplies", 460.0, 0.70, 0.06),
        ("PRD-4014", "Power Supplies", 610.0, 0.68, 0.05),
        ("PRD-4018", "Power Supplies", 265.0, 0.74, 0.05),
    ]
    product_weights = [p[4] for p in product_profiles]

    # Expanded customer portfolio (20 accounts) across Enterprise, Mid-Market & SMB tiers
    partner_profiles = [
        ("CUST-1001", "Enterprise", (7.5, 14.5), 1.50),
        ("CUST-1002", "Enterprise", (6.5, 13.5), 1.40),
        ("CUST-1006", "Enterprise", (8.0, 15.0), 1.30),
        ("CUST-1009", "Enterprise", (6.0, 12.0), 1.22),
        ("CUST-1013", "Enterprise", (7.0, 13.0), 1.18),
        ("CUST-1016", "Enterprise", (8.5, 15.5), 1.15),
        ("CUST-1003", "Mid-Market", (4.0, 9.5), 1.00),
        ("CUST-1004", "Mid-Market", (3.5, 8.5), 0.94),
        ("CUST-1007", "Mid-Market", (4.5, 10.0), 0.88),
        ("CUST-1010", "Mid-Market", (3.0, 8.0), 0.84),
        ("CUST-1014", "Mid-Market", (4.0, 9.0), 0.82),
        ("CUST-1017", "Mid-Market", (3.5, 8.5), 0.78),
        ("CUST-1019", "Mid-Market", (5.0, 10.5), 0.75),
        ("CUST-1005", "SMB", (1.0, 5.0), 0.58),
        ("CUST-1008", "SMB", (1.5, 5.5), 0.54),
        ("CUST-1011", "SMB", (0.5, 4.5), 0.50),
        ("CUST-1012", "SMB", (1.0, 4.0), 0.48),
        ("CUST-1015", "SMB", (1.5, 5.0), 0.45),
        ("CUST-1018", "SMB", (0.5, 3.8), 0.42),
        ("CUST-1020", "SMB", (1.0, 4.5), 0.40),
    ]
    partner_weights = [
        1.55, 1.45, 1.30, 1.20, 1.12, 1.08,
        1.00, 0.95, 0.90, 0.86, 0.82, 0.78, 0.74,
        0.65, 0.60, 0.56, 0.52, 0.48, 0.45, 0.42,
    ]

    # Full 12-month 2026 seasonality curve (all 4 fiscal quarters Q1–Q4)
    month_weights = [0.76, 0.72, 1.10, 0.94, 0.84, 1.08, 0.82, 0.75, 1.06, 1.18, 1.24, 1.30]
    months = list(range(1, 13))

    status_pool = ["Delivered", "Invoiced", "In Fulfillment", "Open", "Cancelled"]
    status_weights = [0.39, 0.31, 0.13, 0.12, 0.05]

    dim_fields = [f for f in fields if f.role.value != "measure"]
    meas_fields = [f for f in fields if f.role.value == "measure"]

    # Guarantee strictly distinct (order_id, item_no) keys with realistic multi-line orders
    rows: List[Dict[str, Any]] = []
    seen_keys = set()
    order_seq = 5000001000
    item_cursor = 1
    current_order_header: Dict[str, Any] = {}
    order_target_lines = 1

    for i in range(num_rows):
        start_new_order = (i == 0) or (item_cursor > order_target_lines)
        if start_new_order:
            order_seq += 1
            item_cursor = 1
            order_target_lines = rng.choices([1, 2, 3, 4], weights=[0.38, 0.36, 0.19, 0.07], k=1)[0]
            mo = rng.choices(months, weights=month_weights, k=1)[0]
            dy = rng.randint(1, 28)
            country, region, tax_rate, _ = rng.choices(geo_pairs, weights=geo_weights, k=1)[0]
            org_code, comp_code, org_mult, _ = rng.choices(org_profiles, weights=org_weights, k=1)[0]
            channel, _, ch_disc_offset, ch_qty_factor = rng.choices(channel_profiles, weights=channel_weights, k=1)[0]
            partner_id, partner_seg, disc_range, qty_mult = rng.choices(partner_profiles, weights=partner_weights, k=1)[0]
            status = rng.choices(status_pool, weights=status_weights, k=1)[0]
            current_order_header = {
                "doc_num": str(order_seq),
                "yr": 2026,
                "mo": mo,
                "dy": dy,
                "quarter": ((mo - 1) // 3) + 1,
                "country": country,
                "region": region,
                "tax_rate": tax_rate,
                "org_code": org_code,
                "comp_code": comp_code,
                "org_mult": org_mult,
                "channel": channel,
                "ch_disc_offset": ch_disc_offset,
                "ch_qty_factor": ch_qty_factor,
                "partner_id": partner_id,
                "partner_seg": partner_seg,
                "disc_range": disc_range,
                "qty_mult": qty_mult,
                "status": status,
                "terms": rng.choice([15, 30, 45, 60]) if partner_seg == "Enterprise" else rng.choice([15, 30]),
            }

        h = current_order_header
        item_code = f"{item_cursor * 10:06d}"
        item_cursor += 1

        prod_id, prod_cat, unit_price_base, cogs_ratio_base, _ = rng.choices(
            product_profiles, weights=product_weights, k=1
        )[0]

        # Statistically varied, coherent numeric values per line item
        base_qty = float(max(2, round(rng.uniform(5, 50) * h["qty_mult"] * h["org_mult"] * h["ch_qty_factor"])))
        unit_price = round(unit_price_base * rng.uniform(0.89, 1.15), 2)
        base_gross = round(base_qty * unit_price, 2)
        raw_disc_pct = rng.uniform(h["disc_range"][0], h["disc_range"][1]) + h["ch_disc_offset"]
        bounded_disc_pct = min(20.0, max(0.0, raw_disc_pct))
        base_discount = round(base_gross * (bounded_disc_pct / 100.0), 2)
        base_net = round(base_gross - base_discount, 2)
        # Keep stored discount rate strictly reconciled with Discount / Gross
        base_discount_pct = round((base_discount / base_gross) * 100.0, 2) if base_gross > 0 else 0.0
        cost_ratio = min(0.82, max(0.44, cogs_ratio_base + rng.uniform(-0.045, 0.045)))
        base_cost = round(base_net * cost_ratio, 2)
        base_tax = round(base_net * h["tax_rate"], 2)
        base_backlog = base_net if h["status"] in ("Open", "In Fulfillment") else 0.0
        base_cycle = round(
            (rng.uniform(2.0, 6.5) if h["status"] in ("Delivered", "Invoiced") else rng.uniform(6.0, 15.0)),
            1,
        )

        # Guarantee distinct (doc_num, item_code) key
        comp_key = (h["doc_num"], item_code)
        while comp_key in seen_keys:
            item_code = f"{item_cursor * 10:06d}"
            item_cursor += 1
            comp_key = (h["doc_num"], item_code)
        seen_keys.add(comp_key)

        row: Dict[str, Any] = {}
        for f in dim_fields:
            tech = f.technical_name
            cat = f.dimension_category.value if f.dimension_category else "other"
            anns = f.annotations or {}
            sem_obj = (anns.get("Common.SemanticObject") or "").lower()
            sap_sem = str(anns.get("sap:semantics") or "").lower()
            label_lower = (f.label or "").lower()
            dt = (f.data_type or "string").lower()

            if cat == "time":
                if anns.get("Common.IsCalendarYearMonth") or sap_sem == "yearmonth":
                    row[tech] = f"{h['yr']:04d}-{h['mo']:02d}"
                elif anns.get("Common.IsFiscalQuarter") or "quarter" in label_lower:
                    row[tech] = f"{h['yr']:04d}-Q{h['quarter']}"
                elif anns.get("Common.IsCalendarYear"):
                    row[tech] = f"{h['yr']:04d}"
                elif dt in ("date", "datetime"):
                    row[tech] = f"{h['yr']:04d}-{h['mo']:02d}-{h['dy']:02d}"
                else:
                    row[tech] = f"{h['yr']:04d}-{h['mo']:02d}"
            elif cat == "geography":
                if anns.get("Semantics.address.country") or "country" in sem_obj:
                    row[tech] = h["country"]
                else:
                    row[tech] = h["region"]
            elif cat == "organization":
                if "company" in sem_obj or "company" in label_lower:
                    row[tech] = h["comp_code"]
                elif "channel" in sem_obj or "channel" in label_lower:
                    row[tech] = h["channel"]
                else:
                    row[tech] = h["org_code"]
            elif cat == "product":
                if "group" in sem_obj or "category" in label_lower:
                    row[tech] = prod_cat
                else:
                    row[tech] = prod_id
            elif cat == "partner":
                if "segment" in sem_obj or "segment" in label_lower:
                    row[tech] = h["partner_seg"]
                else:
                    row[tech] = h["partner_id"]
            elif cat == "status":
                row[tech] = h["status"]
            elif cat == "currency_unit":
                if anns.get("Common.IsCurrency") or sap_sem == "currency-code":
                    row[tech] = "USD"
                else:
                    row[tech] = "EA"
            elif cat == "document":
                if f.is_key and "item" in label_lower:
                    row[tech] = item_code
                elif f.is_key:
                    row[tech] = h["doc_num"]
                else:
                    row[tech] = f"DOC-{h['doc_num']}"
            elif dt == "integer":
                row[tech] = h["terms"]
            elif dt == "boolean":
                row[tech] = rng.choice([True, False])
            else:
                row[tech] = f"{f.label} {rng.randint(1, 4)}"

        for f in meas_fields:
            tech = f.technical_name
            sem_type = (f.semantic_type or "numeric").lower()
            label_text = (f.label or "").lower()
            desc_text = (f.description or "").lower()
            additivity = f.additivity.value if f.additivity else "undetermined"

            def _matches(*keywords: str) -> bool:
                return any(kw in label_text for kw in keywords) or (
                    not label_text and any(kw in desc_text for kw in keywords)
                )

            if sem_type == "currency":
                if _matches("gross", "list value"):
                    row[tech] = base_gross
                elif _matches("discount"):
                    row[tech] = base_discount
                elif _matches("cost"):
                    row[tech] = base_cost
                elif _matches("tax"):
                    row[tech] = base_tax
                elif additivity == "semi_additive" or _matches("backlog", "open"):
                    row[tech] = base_backlog
                elif _matches("net", "revenue"):
                    row[tech] = base_net
                else:
                    row[tech] = round(rng.uniform(5000.0, 60000.0), 2)
            elif sem_type == "ratio":
                if _matches("discount"):
                    row[tech] = base_discount_pct
                else:
                    row[tech] = round(rng.uniform(5.0, 40.0), 2)
            elif sem_type == "duration":
                row[tech] = base_cycle
            elif sem_type == "quantity":
                row[tech] = base_qty
            elif sem_type == "count":
                row[tech] = 1
            elif f.data_type == "integer":
                row[tech] = rng.randint(1, 25)
            else:
                row[tech] = round(rng.uniform(100.0, 5000.0), 2)

        rows.append(row)

    return rows

