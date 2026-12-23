import os
from pathlib import Path
from dotenv import load_dotenv

# Load .env from backend/ or project root; if absent, load non-placeholder LLM keys from .env.example
_project_root = Path(__file__).resolve().parent
_env_path = _project_root / ".env"
if not _env_path.exists():
    _env_path = _project_root.parent / ".env"
_env_example_path = _project_root / ".env.example"
if not _env_example_path.exists():
    _env_example_path = _project_root.parent / ".env.example"
LOADED_ENV_PATH = None

if _env_path.exists():
    load_dotenv(_env_path, override=False)
    LOADED_ENV_PATH = str(_env_path)
elif _env_example_path.exists():
    from dotenv import dotenv_values
    _example_vals = dotenv_values(_env_example_path)
    _llm_keys = (
        "GEMINI_API_KEY", "GEMINI_API_KEY_2", "GEMINI_API_KEY_SECONDARY",
        "GROQ_API_KEY", "GROQ_MODEL",
        "OPENROUTER_API_KEY", "OPENROUTER_MODEL",
        "PRIMARY_PROVIDER", "PRIMARY_MODEL",
        "SECONDARY_PROVIDER", "SECONDARY_MODEL",
        "THIRD_PROVIDER", "THIRD_MODEL",
        "FOURTH_PROVIDER", "FOURTH_MODEL",
    )
    for _k in _llm_keys:
        _v = (_example_vals.get(_k) or "").strip()
        if _v and not _v.lower().startswith("your_") and not _v.lower().startswith("optional_"):
            os.environ.setdefault(_k, _v)
    LOADED_ENV_PATH = str(_env_example_path)
else:
    print(f"⚠️  No .env file found at {_env_path}.")

# SAP S/4HANA ADT Configuration
SAP_HOST = os.getenv("SAP_HOST", "").strip()
SAP_PORT = os.getenv("SAP_PORT", "443").strip()
SAP_CLIENT = os.getenv("SAP_CLIENT", "100").strip()
SAP_USER = os.getenv("SAP_USER", "").strip()
SAP_PASSWORD = os.getenv("SAP_PASSWORD", "")
SAP_BEARER_TOKEN = os.getenv("SAP_BEARER_TOKEN", "").strip()
VERIFY_SSL = os.getenv("VERIFY_SSL", "true").strip().lower() not in ("0", "false", "no")
SAP_BASE_URL = os.getenv("SAP_BASE_URL", "").strip()
ADT_DDL_SOURCE_PATH = os.getenv(
    "ADT_DDL_SOURCE_PATH",
    "/sap/bc/adt/ddic/ddl/sources/{name}/source/main",
).strip()
# Legacy OData service name (no longer required for ADT)
SAP_SERVICE = os.getenv("SAP_SERVICE", "").strip()

# SAP S/4HANA CDS Consumption View Configuration
S4HANA_BASE_URL = os.getenv("S4HANA_BASE_URL")
S4HANA_CLIENT = os.getenv("S4HANA_CLIENT", "100")
S4HANA_USERNAME = os.getenv("S4HANA_USERNAME")
S4HANA_PASSWORD = os.getenv("S4HANA_PASSWORD")
S4HANA_OAUTH_TOKEN_URL = os.getenv("S4HANA_OAUTH_TOKEN_URL")
S4HANA_OAUTH_CLIENT_ID = os.getenv("S4HANA_OAUTH_CLIENT_ID")
S4HANA_OAUTH_CLIENT_SECRET = os.getenv("S4HANA_OAUTH_CLIENT_SECRET")
S4HANA_CATALOG_SERVICE = os.getenv("S4HANA_CATALOG_SERVICE", "/sap/opu/odata/IWFND/CATALOGSERVICE;v=2")
S4HANA_ADT_ENABLED = os.getenv("S4HANA_ADT_ENABLED", "false").lower() in ("1", "true", "yes")
# Data source switch: "mock" (default synthetic demo model) | "live" (actual SAP S/4HANA CDS)
CDS_DATA_SOURCE = os.getenv("CDS_DATA_SOURCE", "mock").strip().lower()

# SAP Analytics Cloud Configuration
SAC_API_URL = os.getenv("SAC_API_URL")
SAC_OAUTH_TOKEN_URL = os.getenv("SAC_OAUTH_TOKEN_URL")
SAC_CLIENT_ID = os.getenv("SAC_CLIENT_ID")
SAC_CLIENT_SECRET = os.getenv("SAC_CLIENT_SECRET")
SAC_TEMPLATE_STORY_ID = os.getenv("SAC_TEMPLATE_STORY_ID")

# LLM Configuration
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
GEMINI_API_KEY_2 = os.getenv("GEMINI_API_KEY_2") or os.getenv("GEMINI_API_KEY_SECONDARY")
GROQ_API_KEY = os.getenv("GROQ_API_KEY")
OPENROUTER_API_KEY = os.getenv("OPENROUTER_API_KEY")
GROQ_MODEL = os.getenv("GROQ_MODEL", "llama-3.3-70b-versatile")
OPENROUTER_MODEL = os.getenv("OPENROUTER_MODEL", "meta-llama/llama-3.3-70b-instruct:free")

# Optional legacy overrides (if explicitly set, takes precedence over dynamic discovery)
PRIMARY_PROVIDER = os.getenv("PRIMARY_PROVIDER")
PRIMARY_MODEL = os.getenv("PRIMARY_MODEL")
SECONDARY_PROVIDER = os.getenv("SECONDARY_PROVIDER")
SECONDARY_MODEL = os.getenv("SECONDARY_MODEL")
THIRD_PROVIDER = os.getenv("THIRD_PROVIDER")
THIRD_MODEL = os.getenv("THIRD_MODEL")
FOURTH_PROVIDER = os.getenv("FOURTH_PROVIDER")
FOURTH_MODEL = os.getenv("FOURTH_MODEL")
