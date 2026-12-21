"""
Loader for the reusable SAC Dashboard Design Reference extracted from
`Sales_Performance_10_Dashboards 1 - Copy.pptx` (Slides 1-18).

Provides a compact, prompt-ready design guide for `LLMDashboardDesigner`
without sending the PPTX binary or hardcoding any fixed dashboard templates.
"""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any, Dict

_REF_PATH = Path(__file__).resolve().parent / "sac_design_reference.json"


@lru_cache(maxsize=1)
def load_sac_design_reference() -> Dict[str, Any]:
    with _REF_PATH.open("r", encoding="utf-8") as fh:
        return json.load(fh)


def get_design_reference_version() -> str:
    return str(load_sac_design_reference().get("reference_version", "1.0.0"))


def format_design_reference_for_prompt() -> Dict[str, Any]:
    """
    Returns a concise, structured subset of the design reference suitable
    for LLM context (zero binary data, zero illustrative business rows,
    zero hardcoded page templates).
    """
    ref = load_sac_design_reference()
    return {
        "reference_id": ref.get("reference_id"),
        "reference_version": ref.get("reference_version"),
        "usage_policy": ref.get("usage_policy"),
        "visual_tokens": {
            "palette": ref.get("color_palette", {}),
            "typography": ref.get("typography", {}),
            "kpi_styling": ref.get("kpi_styling", {}),
            "chart_styling": ref.get("chart_styling", {}),
            "filter_styling": ref.get("filter_styling", {}),
            "table_styling": ref.get("table_styling", {}),
        },
        "layout_principles": ref.get("layout_principles", []),
        "analytical_storytelling_guidelines": ref.get("analytical_storytelling_guidelines", []),
        "interaction_principles": ref.get("interaction_principles", []),
    }
