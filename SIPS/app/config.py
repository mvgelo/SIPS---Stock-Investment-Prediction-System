"""
Central settings for the web app.

IMPORTANT: this module must be imported BEFORE the model package, because it points the
model's database at the app's own data folder (via the STOCK_DB environment variable that
the model's database.py already supports). That keeps stock_price_predictV2/ free of
runtime files.
"""
import os
import secrets
import sys
from pathlib import Path

sys.dont_write_bytecode = True      # never drop __pycache__ folders inside the teammate-owned model package

BASE_DIR = Path(__file__).resolve().parent.parent

# The teammate-owned model package. Not edited by the app.
MODEL_DIR = Path(os.environ.get("MODEL_DIR", BASE_DIR / "stock_price_predictV2"))

# Everything the app creates while running lives here (databases, PDFs, trained-model files).
DATA_DIR = Path(os.environ.get("APP_DATA_DIR", BASE_DIR / "instance"))
REPORTS_DIR = DATA_DIR / "reports"
MODEL_ARTIFACTS_DIR = DATA_DIR / "model_artifacts"
for _d in (DATA_DIR, REPORTS_DIR, MODEL_ARTIFACTS_DIR):
    _d.mkdir(parents=True, exist_ok=True)

# The model's own SQLite file (accounts, wanted list, prices, saved forecasts).
os.environ.setdefault("STOCK_DB", str(DATA_DIR / "stock_system.db"))
# The app's own SQLite file (report index only).
APP_DB = DATA_DIR / "app.db"

HOST = os.environ.get("HOST", "127.0.0.1")
PORT = int(os.environ.get("PORT", "5000"))

# Login that exists out of the box (created on first start if missing; never overwritten afterwards).
DEFAULT_USER = os.environ.get("DEFAULT_USER", "user")
DEFAULT_PASSWORD = os.environ.get("DEFAULT_PASSWORD", "pass1234")
CREATE_DEFAULT_USER = os.environ.get("CREATE_DEFAULT_USER", "1") != "0"      # set to 0 to turn this off

SESSION_MINUTES = int(os.environ.get("SESSION_MINUTES", "15"))     # SRS FR-AUTH02
LOGIN_MAX_FAILS = 5
LOGIN_LOCK_SECONDS = 60

PREDICTION_CACHE_SECONDS = int(os.environ.get("PREDICTION_CACHE_SECONDS", "1800"))
# Forecast horizon chosen by the user: "<amount> <unit>", converted to calendar days.
UNIT_DAYS = {"days": 1, "weeks": 7, "months": 30}
MAX_FORECAST_DAYS = 365
DEFAULT_HORIZON = (1, "weeks")

# USD -> PHP. Live rate is fetched from a free ECB-based API; this is the fallback.
DEFAULT_USD_PHP = float(os.environ.get("USD_PHP_RATE", "61.82"))
FX_CACHE_SECONDS = 6 * 3600


def secret_key():
    """Stable secret for signing session cookies (generated once, stored in the data folder)."""
    env = os.environ.get("SECRET_KEY")
    if env:
        return env
    path = DATA_DIR / "secret_key"
    if not path.exists():
        path.write_text(secrets.token_hex(32))
    return path.read_text().strip()


# Names are only used for display / search suggestions. Any valid ticker still works.
COMPANY_NAMES = {
    "NVDA": "NVIDIA Corporation", "AAPL": "Apple Inc.", "MSFT": "Microsoft Corporation",
    "TSLA": "Tesla, Inc.", "AMZN": "Amazon.com, Inc.", "GOOGL": "Alphabet Inc.",
    "GOOG": "Alphabet Inc. (Class C)", "META": "Meta Platforms, Inc.", "INTC": "Intel Corporation",
    "AMD": "Advanced Micro Devices, Inc.", "NFLX": "Netflix, Inc.", "ORCL": "Oracle Corporation",
    "CRM": "Salesforce, Inc.", "ADBE": "Adobe Inc.", "AVGO": "Broadcom Inc.", "QCOM": "Qualcomm Incorporated",
    "CSCO": "Cisco Systems, Inc.", "IBM": "International Business Machines", "UBER": "Uber Technologies, Inc.",
    "DIS": "The Walt Disney Company", "NKE": "NIKE, Inc.", "KO": "The Coca-Cola Company",
    "PEP": "PepsiCo, Inc.", "MCD": "McDonald's Corporation", "WMT": "Walmart Inc.", "COST": "Costco Wholesale Corporation",
    "JPM": "JPMorgan Chase & Co.", "BAC": "Bank of America Corporation", "V": "Visa Inc.", "MA": "Mastercard Incorporated",
    "PYPL": "PayPal Holdings, Inc.", "JNJ": "Johnson & Johnson", "PFE": "Pfizer Inc.", "UNH": "UnitedHealth Group",
    "XOM": "Exxon Mobil Corporation", "CVX": "Chevron Corporation", "BA": "The Boeing Company",
    "SPY": "SPDR S&P 500 ETF Trust", "QQQ": "Invesco QQQ Trust", "SMCI": "Super Micro Computer, Inc.",
    "PLTR": "Palantir Technologies Inc.", "SHOP": "Shopify Inc.", "SBUX": "Starbucks Corporation",
}
