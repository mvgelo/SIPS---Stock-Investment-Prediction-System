"""
THE ONLY FILE THAT TALKS TO THE MODEL PACKAGE (stock_price_predictV2/).

Rule of thumb for the team
--------------------------
* The model owner edits files inside stock_price_predictV2/ freely (features, algorithm,
  horizons, timing rule ...). The web app never edits them.
* The web app only calls the model through the functions below. If a model change breaks
  something, this is the one file to adjust. `python -m unittest tests.test_contract`
  tells you quickly whether the model still returns what the app expects.

What the app expects from the model
-----------------------------------
database.py    : init_db, normalize_ticker, get_prices, count_prices, get_track_record, connect, _hash_password
stock_api.py   : create_account, login, add_wanted_stock, remove_wanted_stock, get_wanted_list,
                 get_yfinance_dataset, MIN_ROWS, live_update, predict_stock, import_csv_to_dataset
predict_stock/live_update accept `horizon` as a positive INT = number of trading days (the app uses this
for the user's "N days / weeks / months" choice). Result keys:
    stock, horizon, last_date, last_close, past_month[{date, actual, predicted}],
    forecast[{date, predicted}], metrics{mae, mape, naive_mape, directional_accuracy},
    timing ('favorable'|'neutral'|'unfavorable'), generated_at,
    and (from live_update) live_price, live_price_date, updated_at, track_record, prediction_check
"""
import sys
import threading
import time
from collections import defaultdict
from datetime import timedelta

import pandas as pd

from . import config  # noqa: F401  (must come first: sets STOCK_DB before the model is imported)

if not config.MODEL_DIR.exists():
    raise RuntimeError(f"Model folder not found: {config.MODEL_DIR}")
if str(config.MODEL_DIR) not in sys.path:
    sys.path.insert(0, str(config.MODEL_DIR))

import database as _db            # noqa: E402  (model)
import stock_api as _api          # noqa: E402  (model)

# Keep the model's trained files (.pkl/.gz) out of the model folder: point its artifact dir at ours.
# This is a runtime setting, not an edit to the model's source.
_api.MODEL_DIR = str(config.MODEL_ARTIFACTS_DIR)

# Calendar ranges ending at the latest stored date: 1M on Oct 27 means Sep 27 -> Oct 27.
RANGE_OFFSETS = {
    "1W": pd.DateOffset(days=7), "1M": pd.DateOffset(months=1), "3M": pd.DateOffset(months=3),
    "6M": pd.DateOffset(months=6), "1Y": pd.DateOffset(years=1), "ALL": None,
}
SPARK_POINTS = 8


class AdapterError(Exception):
    """A problem that should be shown to the user as-is (not a bug)."""


# --------------------------------------------------------------------------- #
# setup / accounts
# --------------------------------------------------------------------------- #
def init():
    _db.init_db()


def ensure_default_account():
    """First start: create the default login (config.DEFAULT_USER / DEFAULT_PASSWORD) if it doesn't exist.

    Only runs on a brand-new database (no accounts at all). The account also gets the bundled NVDA sample data on
    its watchlist so the app is usable offline straight away. Once the client changes the username or password,
    nothing here ever recreates or resets the default login.
    """
    if not config.CREATE_DEFAULT_USER:
        return None
    if list_accounts():                    # any existing account (even a renamed default) -> never create another
        return None
    try:
        acc_id = _api.create_account(config.DEFAULT_USER, config.DEFAULT_PASSWORD)
    except ValueError:
        return None
    try:
        sample = config.MODEL_DIR / "data" / "NVDA.csv"
        if _db.count_prices("NVDA") < _api.MIN_ROWS and sample.exists():
            _api.import_csv_to_dataset("NVDA", str(sample))
        if _db.count_prices("NVDA") >= _api.MIN_ROWS:
            _api.add_wanted_stock(acc_id, "NVDA")
    except Exception:                      # sample data is a convenience; never block startup
        pass
    return acc_id


def login(name, password):
    """accID on success, None on failure."""
    return _api.login(name, password)


def create_account(name, password):
    return _api.create_account(name, password)


def list_accounts():
    _db.init_db()
    with _db.connect() as conn:
        return [dict(r) for r in conn.execute("SELECT accID, name FROM accounts ORDER BY accID")]


def account_name(acc_id):
    with _db.connect() as conn:
        row = conn.execute("SELECT name FROM accounts WHERE accID = ?", (acc_id,)).fetchone()
    return row["name"] if row else None


def change_password(acc_id, current, new):
    name = account_name(acc_id)
    if not name or _api.login(name, current) is None:
        raise AdapterError("Current password is incorrect.")
    if len(new or "") < 6:
        raise AdapterError("New password must be at least 6 characters.")
    with _db.connect() as conn:
        conn.execute("UPDATE accounts SET password = ? WHERE accID = ?", (_db._hash_password(new), acc_id))


def change_username(acc_id, new_name, password):
    """Rename the account. Needs the current password. Returns the new (trimmed) name."""
    new_name = (new_name or "").strip()
    old = account_name(acc_id)
    if not old or _api.login(old, password) is None:
        raise AdapterError("Current password is incorrect.")
    if not 3 <= len(new_name) <= 32:
        raise AdapterError("Username must be 3 to 32 characters.")
    if any(c.isspace() for c in new_name):
        raise AdapterError("Username cannot contain spaces.")
    if any(a["name"].lower() == new_name.lower() and a["accID"] != acc_id for a in list_accounts()):
        raise AdapterError("That username is already taken.")
    with _db.connect() as conn:
        conn.execute("UPDATE accounts SET name = ? WHERE accID = ?", (new_name, acc_id))
    return new_name


# --------------------------------------------------------------------------- #
# watchlist
# --------------------------------------------------------------------------- #
def normalize(ticker):
    return _db.normalize_ticker(ticker)           # raises ValueError on a bad symbol


def watchlist(acc_id):
    return _api.get_wanted_list(acc_id)


def on_watchlist(acc_id, ticker):
    return normalize(ticker) in watchlist(acc_id)


def ensure_data(ticker):
    """Make sure the model has enough stored history for this ticker (downloads if not)."""
    if _db.count_prices(ticker) >= _api.MIN_ROWS:
        return
    try:
        _api.get_yfinance_dataset(ticker)
    except ModuleNotFoundError as exc:
        raise AdapterError("The 'yfinance' package is not installed on the server.") from exc
    except Exception as exc:
        raise AdapterError(f"Could not download price history for {ticker}: {exc}") from exc
    if _db.count_prices(ticker) < _api.MIN_ROWS:
        raise AdapterError(f"{ticker} has fewer than {_api.MIN_ROWS} days of history, which the model needs.")


def add_stock(acc_id, raw_ticker):
    """Returns (ticker, added_bool). Downloads history first so the model can use it."""
    ticker = normalize(raw_ticker)
    if ticker in watchlist(acc_id):
        return ticker, False
    ensure_data(ticker)
    return ticker, _api.add_wanted_stock(acc_id, ticker)


def remove_stock(acc_id, ticker):
    return _api.remove_wanted_stock(acc_id, ticker)


def company_name(ticker):
    return config.COMPANY_NAMES.get(ticker, ticker)


# --------------------------------------------------------------------------- #
# prices
# --------------------------------------------------------------------------- #
def _rows(df):
    return [
        {"date": r.Date.strftime("%Y-%m-%d"), "open": float(r.Open), "high": float(r.High),
         "low": float(r.Low), "close": float(r.Close), "volume": int(r.Volume or 0)}
        for r in df.itertuples(index=False)
    ]


def summary(ticker):
    """Latest stored price, day change and a tiny sparkline."""
    df = _db.get_prices(ticker)
    if df.empty:
        raise AdapterError(f"No stored prices for {ticker}.")
    tail = df.tail(max(SPARK_POINTS, 2))
    last, prev = float(tail["Close"].iloc[-1]), float(tail["Close"].iloc[-2])
    return {
        "ticker": ticker, "name": company_name(ticker),
        "price": last, "date": tail["Date"].iloc[-1].strftime("%Y-%m-%d"),
        "change": last - prev, "change_pct": (last - prev) / prev * 100 if prev else 0.0,
        "spark": [float(v) for v in tail["Close"].tail(SPARK_POINTS)],
    }


def history(ticker, rng="1M"):
    rng = str(rng).upper()
    if rng not in RANGE_OFFSETS:
        raise ValueError("range must be one of " + ", ".join(RANGE_OFFSETS))
    df = _db.get_prices(ticker)
    if df.empty:
        raise AdapterError(f"No stored prices for {ticker}.")
    offset = RANGE_OFFSETS[rng]
    if offset is not None:
        df = df[df["Date"] >= df["Date"].iloc[-1] - offset]
    return _rows(df)


def raw_prices(ticker):
    return _db.get_prices(ticker)


# --------------------------------------------------------------------------- #
# prediction
# --------------------------------------------------------------------------- #
_cache = {}
_locks = defaultdict(threading.Lock)


def parse_horizon(amount, unit):
    """('2', 'Weeks') -> (14, 'next 2 weeks'): calendar days + label. Raises ValueError for bad input."""
    u = str(unit or "").strip().lower()
    if u in ("day", "week", "month"):
        u += "s"
    if u not in config.UNIT_DAYS:
        raise ValueError("Unit must be days, weeks or months.")
    if isinstance(amount, bool) or (isinstance(amount, float) and not amount.is_integer()):
        raise ValueError("Enter a whole number for the forecast length.")
    try:
        n = int(str(amount).strip())
    except (TypeError, ValueError):
        raise ValueError("Enter a whole number for the forecast length.")
    days = n * config.UNIT_DAYS[u]
    if n < 1 or days > config.MAX_FORECAST_DAYS:
        raise ValueError(f"Forecast length must be between 1 day and {config.MAX_FORECAST_DAYS} days "
                         f"(about {config.MAX_FORECAST_DAYS // config.UNIT_DAYS['months']} months).")
    return days, f"next {n} {u[:-1] if n == 1 else u}"


def _trading_days(start, days):
    """Weekdays in the window (start, start + days]; never less than 1. This is the `horizon` the model gets."""
    window = pd.bdate_range(start + timedelta(days=1), start + timedelta(days=days))
    return max(1, len(window))


def _run_model(ticker, n_trading_days):
    """Run the model's own live pipeline; fall back to stored data if the network is down."""
    got, warning = {}, None
    try:
        result = _api.live_update(ticker, live=False, horizon=n_trading_days, on_update=got.update)
        result = got or result
    except Exception as exc:               # no internet, Yahoo hiccup, price-mismatch guard ...
        warning = str(exc)
        result = _api.predict_stock(ticker, n_trading_days, auto_fetch=False)
        result.update(
            live_price=result["last_close"], live_price_date=result["last_date"],
            updated_at=result["generated_at"], track_record=_db.get_track_record(ticker, 10),
            prediction_check=None,
        )
    return result, warning


def backfill_gap(ticker):
    """Keep the stored price history contiguous.

    The model's live update only pulls the last 7 days. If the app has not refreshed this stock for longer
    than that (e.g. the bundled sample data, or you were away for a few weeks), the days in between would be
    missing and every rolling feature / backtest would silently run over a hole. So: if the newest stored bar
    is more than 6 days old, download the missing stretch first (the model skips dates it already has).
    Offline this is skipped; predict() then falls back to the stored data and flags it as stale.
    """
    df = _db.get_prices(ticker)
    if df.empty:
        return
    last = df["Date"].iloc[-1].normalize()
    today = pd.Timestamp.today().normalize()
    if (today - last).days <= 6:
        return
    try:
        _api.get_yfinance_dataset(ticker, start_date=last - pd.Timedelta(days=3), end_date=today)
    except Exception:
        pass


def _close_before(ticker, first_date):
    """Last stored trading day before `first_date` (lets the chart cover a weekend that opens the month)."""
    df = _db.get_prices(ticker)
    df = df[df["Date"] < pd.Timestamp(first_date)]
    if df.empty:
        return None
    return {"date": df["Date"].iloc[-1].strftime("%Y-%m-%d"), "actual": float(df["Close"].iloc[-1])}


def _shape(result, warning, days, label):
    """Turn the model's dict into the compact JSON the UI draws (forecast trimmed to the chosen window)."""
    cur_price = float(result.get("live_price", result["last_close"]))
    cur_date = result.get("live_price_date", result["last_date"])
    limit = str(pd.Timestamp(cur_date) + timedelta(days=days))[:10]
    forecast = [{"date": f["date"], "predicted": float(f["predicted"])} for f in result["forecast"]]
    forecast = [f for f in forecast if f["date"] <= limit] or forecast[:1]      # always at least the next trading day

    end = forecast[-1]
    move_pct = (end["predicted"] - cur_price) / cur_price * 100
    chk = result.get("prediction_check")
    return {
        "ticker": result["stock"], "name": company_name(result["stock"]),
        "days": days, "trading_days": int(result.get("horizon_days", len(forecast))),
        "horizon_label": label,
        "current": {"price": cur_price, "date": cur_date},
        "forecast": forecast,
        "end": end,
        "expected_move_pct": float(move_pct),
        "expected_move_abs": float(end["predicted"] - cur_price),
        "timing": str(result["timing"]).lower(),
        "past_month": [{"date": r["date"], "actual": float(r["actual"]), "predicted": float(r["predicted"])}
                       for r in result["past_month"]],
        # the calendar month the backtest chart covers, e.g. 2026-09-27 -> 2026-10-27
        "month_window": {"start": str((pd.Timestamp(result["last_date"]) - pd.DateOffset(months=1)).date()),
                         "end": max(cur_date, result["last_date"]),
                         "before": _close_before(result["stock"], result["past_month"][0]["date"])},
        "track_record": [{"date": r["date"], "actual": float(r["actual"]), "predicted": float(r["predicted"]),
                          "error_pct": float(r["error_pct"])} for r in (result.get("track_record") or [])],
        "prediction_check": (None if not chk else {k: chk[k] for k in ("date", "predicted", "actual", "error_pct")}),
        "metrics": {k: float(v) for k, v in result["metrics"].items()},
        "updated_at": int(result.get("updated_at", result["generated_at"])),
        "stale": warning is not None,
        "warning": warning,
    }


def predict(ticker, amount=1, unit="weeks", refresh=False):
    """Cached prediction for the next `amount` days/weeks/months (default 30 min). `refresh=True` re-runs the model."""
    days, label = parse_horizon(amount, unit)
    key = (ticker, days, label)
    hit = _cache.get(key)
    fresh = lambda e: e and time.time() - e["at"] < config.PREDICTION_CACHE_SECONDS
    if fresh(hit) and not refresh:
        return hit["data"]
    with _locks[key]:
        hit = _cache.get(key)
        if hit and (time.time() - hit["at"] < 5 or (fresh(hit) and not refresh)):
            return hit["data"]                  # another request just computed it
        backfill_gap(ticker)
        prices = _db.get_prices(ticker)
        if prices.empty:
            raise AdapterError(f"No stored prices for {ticker}.")
        n = _trading_days(prices["Date"].iloc[-1].date(), days)
        try:
            result, warning = _run_model(ticker, n)
        except ValueError as exc:
            raise AdapterError(str(exc)) from exc
        data = _shape(result, warning, days, label)
        _cache[key] = {"at": time.time(), "data": data}
        return data


def cached_timing(ticker):
    """Timing for the default length (1 week) if it has already been computed, else None."""
    days, label = parse_horizon(*config.DEFAULT_HORIZON)
    hit = _cache.get((ticker, days, label))
    return hit["data"]["timing"] if hit else None


def forget(ticker):
    for key in [k for k in _cache if k[0] == ticker]:
        _cache.pop(key, None)


# --------------------------------------------------------------------------- #
# command-line helpers (used by manage.py)
# --------------------------------------------------------------------------- #
def import_csv(ticker, path):
    return _api.import_csv_to_dataset(ticker, path)


def fetch_history(ticker):
    ticker = normalize(ticker)
    df = _api.get_yfinance_dataset(ticker)
    return {"stock": ticker, "inserted": df.attrs.get("inserted"), "skipped": df.attrs.get("skipped")}
