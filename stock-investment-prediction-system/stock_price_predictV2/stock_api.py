import os
import threading
import time
from datetime import datetime, timedelta

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import GradientBoostingRegressor
from sklearn.preprocessing import StandardScaler

import database
from features import build_features, load_price_csv, next_day_feature_row

HORIZONS = {"day": 1, "week": 7, "month": 30, "2-month": 60, "year": 360}      # trading days
BACKTEST_MONTHS = 1                       # "past month" of model output = this many CALENDAR months back from the last stored date
MIN_ROWS = 150                            # minimum stored days needed to train
MODEL_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "models")
_UNITS = {"day": "days", "month": "months", "year": "years"}


# --------------------------------------------------------------------------- #
# accounts + wanted list (thin wrappers so the frontend imports from one module)
# --------------------------------------------------------------------------- #
def create_account(name, password):
    database.init_db()
    return database.create_account(name, password)


def login(name, password):
    """Returns accID on success, None on failure."""
    database.init_db()
    return database.verify_login(name, password)


def add_wanted_stock(accID, stock_name):
    database.init_db()
    return database.add_wanted_stock(accID, stock_name)


def remove_wanted_stock(accID, stock_name):
    database.init_db()
    return database.remove_wanted_stock(accID, stock_name)


def get_wanted_list(accID):
    database.init_db()
    return database.get_wanted_list(accID)


# --------------------------------------------------------------------------- #
# datasets
# --------------------------------------------------------------------------- #
def _download_yf(ticker, start, end):
    """
    The only function that talks to yfinance (easy to swap out in tests).
    `end` is exclusive, as in yfinance. Returns Date/Open/High/Low/Close/Volume.
    """
    import yfinance as yf

    df = yf.download(
        ticker,
        start=pd.Timestamp(start).strftime("%Y-%m-%d"),
        end=pd.Timestamp(end).strftime("%Y-%m-%d"),
        interval="1d",
        auto_adjust=False,
        progress=False,
    )
    if df is None or df.empty:
        raise ValueError(f"yfinance returned no data for {ticker!r} ({start} -> {end}).")
    if isinstance(df.columns, pd.MultiIndex):
        df.columns = df.columns.get_level_values(0)
    df = df.reset_index()
    return df[["Date", "Open", "High", "Low", "Close", "Volume"]].dropna(subset=["Close"])


def _group_dataset(df, sorted_by):
    key = str(sorted_by).strip().lower().rstrip("s")
    if key not in ("day", "month", "year"):
        raise ValueError("sorted_by must be 'days', 'months' or 'years'.")
    if key == "day" or df.empty:
        return df
    freq = "M" if key == "month" else "Y"
    g = df.groupby(df["Date"].dt.to_period(freq))
    out = g.agg(
        Date=("Date", "max"),
        Open=("Open", "first"),
        High=("High", "max"),
        Low=("Low", "min"),
        Close=("Close", "last"),
        Volume=("Volume", "sum"),
    ).reset_index(drop=True)
    return out.sort_values("Date").reset_index(drop=True)


def get_yfinance_dataset(stockname, start_date=None, end_date=None, sorted_by="days"):
    """
    Download a stock's daily history from yfinance, store it, and return it.

    start_date  empty -> 5 years before end_date
    end_date    empty -> today (latest available)
    sorted_by   'days' (one row per day), 'months' or 'years' (rows aggregated per period)

    Dates already in the database are skipped (never duplicated / overwritten).
    The returned DataFrame has .attrs['inserted'] and .attrs['skipped'] counts.
    """
    ticker = database.normalize_ticker(stockname)
    end = pd.Timestamp(end_date).normalize() if end_date else pd.Timestamp.today().normalize()
    start = pd.Timestamp(start_date).normalize() if start_date else end - pd.DateOffset(years=5)
    if start > end:
        raise ValueError("start_date must be on or before end_date.")

    database.init_db()
    fresh = _download_yf(ticker, start, end + pd.Timedelta(days=1))   # yfinance end is exclusive
    inserted, skipped = database.insert_prices(ticker, fresh)

    df = _group_dataset(database.get_prices(ticker, start, end), sorted_by)
    df.attrs["inserted"], df.attrs["skipped"] = inserted, skipped
    return df


def import_csv_to_dataset(stockname, csv_path):
    """Load a local CSV (Date + Close, optional Volume) into the same database, skipping known dates."""
    ticker = database.normalize_ticker(stockname)
    database.init_db()
    inserted, skipped = database.insert_prices(ticker, load_price_csv(csv_path))
    return {"stock": ticker, "inserted": inserted, "skipped": skipped}


def _ensure_dataset(ticker):
    """Make sure enough history is stored to train on (downloads 5y if not)."""
    if database.count_prices(ticker) < MIN_ROWS:
        get_yfinance_dataset(ticker)


def _fetch_latest(ticker):
    """
    Pull the last few days from yfinance and OVERWRITE them (today's bar changes live).
    Before overwriting, the fresh prices are compared with what is already stored for the
    same dates. If they disagree wildly (stock split, or test/synthetic data mixed into the
    same database) the update is refused, because training on mixed price levels gives nonsense.
    """
    today = pd.Timestamp.today().normalize()
    recent = _download_yf(ticker, today - pd.Timedelta(days=7), today + pd.Timedelta(days=1))
    recent["Date"] = pd.to_datetime(recent["Date"])

    stored = database.get_prices(ticker, recent["Date"].min(), recent["Date"].max())
    both = stored.merge(recent[["Date", "Close"]], on="Date", suffixes=("_old", "_new"))
    if len(both) and (((both["Close_new"] / both["Close_old"]) - 1).abs() > 0.25).any():
        raise ValueError(
            f"Stored prices for {ticker} don't match yfinance for the same dates "
            f"(stored {both['Close_old'].iloc[-1]:.2f} vs live {both['Close_new'].iloc[-1]:.2f}). "
            f"The database probably holds test/synthetic or pre-split data. "
            f"Fix: call reset_stock_data('{ticker}') or delete the .db file, then run again."
        )
    database.upsert_prices(ticker, recent)
    return float(recent["Close"].iloc[-1]), str(pd.Timestamp(recent["Date"].iloc[-1]).date())


def reset_stock_data(stockname):
    """Delete all stored prices and saved forecasts for one stock (start fresh). Returns rows removed."""
    database.init_db()
    return database.reset_stock_data(database.normalize_ticker(stockname))


# --------------------------------------------------------------------------- #
# model + prediction
# --------------------------------------------------------------------------- #
def _fit(X, y):
    scaler = StandardScaler().fit(X)
    model = GradientBoostingRegressor(
        n_estimators=200, max_depth=2, learning_rate=0.03,
        subsample=0.8, loss="huber", random_state=42,
    )
    model.fit(scaler.transform(X), y)
    return model, scaler


FULL_TRUST_STEPS = 5      # first week: pure model output
DECAY_HALF_LIFE = 10      # beyond that, trust in the model halves every 10 steps


def _roll_forecast(model, scaler, feature_cols, history, n_steps, drift=0.0):
    """
    Predict n_steps business days ahead, feeding each prediction back in as if observed.
    `history` needs Date/Close/Volume. Returns [(date, predicted_close), ...].

    Repeated feed-back makes errors compound, so after FULL_TRUST_STEPS the model's daily
    return is blended toward `drift` (the stock's average daily log-return in the training
    data) with a weight that halves every DECAY_HALF_LIFE steps. Long forecasts therefore
    settle into the historical trend instead of running away.
    """
    history = history[["Date", "Close", "Volume"]].copy()
    last_date = history["Date"].iloc[-1]
    last_volume = history["Volume"].iloc[-1]
    out = []
    for step in range(1, n_steps + 1):
        x = next_day_feature_row(history, feature_cols)
        ret = float(np.clip(model.predict(scaler.transform(x))[0], -0.15, 0.15))
        if step > FULL_TRUST_STEPS:
            w = 0.5 ** ((step - FULL_TRUST_STEPS) / DECAY_HALF_LIFE)
            ret = w * ret + (1 - w) * drift
        next_close = float(history["Close"].iloc[-1] * np.exp(ret))
        next_date = last_date + pd.tseries.offsets.BDay(1)
        out.append((next_date, next_close))
        history = pd.concat(
            [history, pd.DataFrame({"Date": [next_date], "Close": [next_close], "Volume": [last_volume]})],
            ignore_index=True,
        )
        last_date = next_date
    return out


def _ts(date):
    """Unix timestamp in seconds."""
    return int(pd.Timestamp(date).timestamp())


def _horizon_days(horizon):
    if isinstance(horizon, int) and horizon > 0:
        return horizon
    if str(horizon).lower() in HORIZONS:
        return HORIZONS[str(horizon).lower()]
    raise ValueError("horizon must be 'week', 'month' or a positive number of trading days.")


def predict_stock(stockname, horizon="week", auto_fetch=True, save_model=True):
    """
    Train on the stored dataset and return numbers only (no printing, no charts):

    {
      "stock", "horizon", "horizon_days", "generated_at" (unix s),
      "last_date", "last_close",
      "past_month": [{"timestamp", "date", "actual", "predicted"}, ...],  # oldest -> newest
      "forecast":   [{"timestamp", "date", "predicted"}, ...],           # oldest -> newest
      "metrics":    {"mae", "mape", "naive_mape", "directional_accuracy"},
      "expected_move_pct", "timing"   # 'favorable' / 'neutral' / 'unfavorable'
    }

    The past-month predictions are honest out-of-sample numbers: that model is trained
    on everything EXCEPT the last calendar month (e.g. Sep 27 -> Oct 27), then asked to predict
    each trading day inside it.
    The forecast comes from a second model trained on all stored data.
    Timestamps are Unix seconds, sorted ascending.
    """
    ticker = database.normalize_ticker(stockname)
    n_future = _horizon_days(horizon)
    database.init_db()
    if auto_fetch:
        _ensure_dataset(ticker)

    df = database.get_prices(ticker)
    if len(df) < MIN_ROWS:
        raise ValueError(f"Need at least {MIN_ROWS} stored days for {ticker}; have {len(df)}.")

    X, y, dates, feature_cols, prev_close, close = build_features(df)
    # past month = every trading day from (last date - 1 calendar month) to the last date
    month_start = pd.Timestamp(dates[-1]) - pd.DateOffset(months=BACKTEST_MONTHS)
    n_back = int((pd.to_datetime(dates) >= month_start).sum())
    n_back = max(5, min(n_back, len(X) // 5))

    # ---- past month: train without it, predict it ----
    bt_model, bt_scaler = _fit(X[:-n_back], y[:-n_back])
    bt_ret = bt_model.predict(bt_scaler.transform(X[-n_back:]))
    bt_pred = prev_close[-n_back:] * np.exp(bt_ret)
    bt_actual = close[-n_back:]
    bt_dates = pd.to_datetime(dates[-n_back:])

    past_month = [
        {"timestamp": _ts(d), "date": str(d.date()), "actual": float(a), "predicted": float(p)}
        for d, a, p in zip(bt_dates, bt_actual, bt_pred)
    ]
    naive = prev_close[-n_back:]
    metrics = {
        "mae": float(np.mean(np.abs(bt_actual - bt_pred))),
        "mape": float(np.mean(np.abs((bt_actual - bt_pred) / bt_actual)) * 100),
        "naive_mape": float(np.mean(np.abs((bt_actual - naive) / bt_actual)) * 100),
        "directional_accuracy": float(np.mean(np.sign(bt_ret) == np.sign(y[-n_back:])) * 100),
    }

    # ---- forecast: train on everything, roll forward day by day ----
    model, scaler = _fit(X, y)
    last_close = float(df["Close"].iloc[-1])
    forecast = [
        {"timestamp": _ts(d), "date": str(d.date()), "predicted": p}
        for d, p in _roll_forecast(model, scaler, feature_cols, df, n_future, float(np.mean(y)))
    ]

    if save_model:
        os.makedirs(MODEL_DIR, exist_ok=True)
        joblib.dump({"model": model, "feature_cols": feature_cols},
                    os.path.join(MODEL_DIR, f"{ticker}_model.pkl"))
        joblib.dump(scaler, os.path.join(MODEL_DIR, f"{ticker}_scaler.gz"))

    move = (forecast[-1]["predicted"] - last_close) / last_close * 100
    timing = "favorable" if move > 0.5 else "unfavorable" if move < -0.5 else "neutral"

    return {
        "stock": ticker,
        "horizon": horizon if isinstance(horizon, str) else f"{n_future}d",
        "horizon_days": n_future,
        "generated_at": int(time.time()),
        "last_date": str(df["Date"].iloc[-1].date()),
        "last_close": last_close,
        "past_month": past_month,
        "forecast": forecast,
        "metrics": metrics,
        "expected_move_pct": float(move),
        "timing": timing,
    }


# --------------------------------------------------------------------------- #
# predict from past records only (no updating)
# --------------------------------------------------------------------------- #
def past_record_predict(stockname, start_date, end_date, sorted_by="months", fetch_if_missing=True):
    """
    Train ONLY on stored records from start_date to end_date, then predict the close
    exactly 1 day / 1 month / 1 year AFTER end_date (sorted_by = 'days' | 'months' | 'years').

    - It never moves forward: no live data, no loop, nothing after end_date is used to train.
    - If the stored records for that range are too few, the missing PAST range
      (start_date..end_date only) is downloaded once; set fetch_if_missing=False to forbid even that.
    - Training stays on daily rows whatever sorted_by is; sorted_by only chooses the
      size of the step after end_date. If the target lands on a weekend it moves to the next business day.
    - If the stored data happens to contain the target day, 'actual' and 'error_pct' are filled
      in so you can see how right the prediction was (otherwise they are None).

    Returns one dict (numbers only); show it with display.display_past_record_prediction.
    """
    ticker = database.normalize_ticker(stockname)
    unit = str(sorted_by).strip().lower().rstrip("s")
    if unit not in _UNITS:
        raise ValueError("sorted_by must be 'days', 'months' or 'years'.")
    start, end = pd.Timestamp(start_date).normalize(), pd.Timestamp(end_date).normalize()
    if start >= end:
        raise ValueError("start_date must be before end_date.")

    database.init_db()
    df = database.get_prices(ticker, start, end)
    if len(df) < MIN_ROWS and fetch_if_missing:
        get_yfinance_dataset(ticker, start, end)            # past range only
        df = database.get_prices(ticker, start, end)
    if len(df) < MIN_ROWS:
        raise ValueError(
            f"Need at least {MIN_ROWS} stored days between {start.date()} and {end.date()} "
            f"for {ticker}; have {len(df)}. Use a longer range."
        )

    X, y, _, feature_cols, _, _ = build_features(df)
    model, scaler = _fit(X, y)

    last_date = df["Date"].iloc[-1]
    last_close = float(df["Close"].iloc[-1])
    target = end + pd.DateOffset(**{_UNITS[unit]: 1})
    target = target + pd.offsets.BDay(0)                       # weekend -> next business day
    steps = len(pd.bdate_range(last_date + pd.Timedelta(days=1), target))
    target_date, predicted = _roll_forecast(model, scaler, feature_cols, df, steps, float(np.mean(y)))[-1]

    actual_df = database.get_prices(ticker, target_date, target_date)
    actual = float(actual_df["Close"].iloc[0]) if len(actual_df) else None

    return {
        "stock": ticker,
        "start_date": str(start.date()),
        "end_date": str(end.date()),
        "sorted_by": unit + "s",
        "trained_on_rows": int(len(df)),
        "last_known_date": str(last_date.date()),
        "last_known_close": last_close,
        "target_date": str(target_date.date()),
        "target_timestamp": _ts(target_date),
        "steps_ahead": int(steps),
        "predicted_close": float(predicted),
        "expected_move_pct": float((predicted - last_close) / last_close * 100),
        "actual": actual,
        "error_pct": None if actual is None else float((predicted - actual) / actual * 100),
    }


# --------------------------------------------------------------------------- #
# daily live updates
# --------------------------------------------------------------------------- #
def _seconds_until(run_at):
    """Seconds until the next local 'HH:MM'."""
    hh, mm = (int(x) for x in run_at.split(":"))
    now = datetime.now()
    nxt = now.replace(hour=hh, minute=mm, second=0, microsecond=0)
    if nxt <= now:
        nxt += timedelta(days=1)
    return (nxt - now).total_seconds()


def live_update(stockname, live=False, horizon="week", run_at=None, period_sec=86400,
                retry_sec=3600, on_update=None, max_updates=None, stop_event=None, sleep_fn=None):
    """
    The dataset grows ONE ROW PER DAY.

    live=False  -> "stationed": fetch the latest daily data once, predict once, show once, return.
    live=True   -> runs forever, once per day: pull the newest daily data from yfinance,
                   add it to the stored dataset, retrain, make a new prediction, show it.
                   It stops only when stop_event is set, Ctrl+C is pressed, or the program ends.
                   Everything is saved in the database, so after a restart it simply carries on.

    run_at      'HH:MM' local time of the daily update (e.g. '06:00', after the market closed).
                None -> repeat every `period_sec` seconds after the previous update.
    period_sec  86400 = one day. Only shorten it for testing.
    retry_sec   if a day's update fails (network down), retry after this many seconds.
    on_update   function(result) called after every update. Defaults to display.display_prediction.
    max_updates stop after this many successful updates (None = never stop by count).
    stop_event  threading.Event; set it (from a frontend button, say) to stop the loop.
    sleep_fn    function(seconds) used to wait; live_chart passes one that keeps its window alive.

    Each result is the predict_stock() dict plus 'live_price' (latest daily close), 'live_price_date',
    'updated_at', 'track_record' (recent predicted-vs-actual days) and 'prediction_check'
    (what was predicted for today's bar yesterday vs what actually happened, or None).
    Returns the last result.
    """
    ticker = database.normalize_ticker(stockname)
    stop_event = stop_event or threading.Event()
    if on_update is None:
        from display import display_prediction as on_update

    database.init_db()
    _ensure_dataset(ticker)

    result, updates = None, 0
    try:
        while not stop_event.is_set():
            ok = True
            try:
                price, price_date = _fetch_latest(ticker)
                result = predict_stock(ticker, horizon, auto_fetch=False)
                database.save_predictions(
                    ticker, result["last_date"], [(f["date"], f["predicted"]) for f in result["forecast"]]
                )
                track = database.get_track_record(ticker, 10)
                result.update(
                    live_price=price, live_price_date=price_date, updated_at=int(time.time()),
                    track_record=track,
                    prediction_check=track[-1] if track and track[-1]["date"] == price_date else None,
                )
                on_update(result)
            except Exception as exc:                  # a flaky network call shouldn't kill the loop
                if result is None or not live:
                    raise
                ok = False
                print(f"[live_update] {ticker}: update failed ({exc}); retrying in {retry_sec}s")

            if ok:
                updates += 1
            if not live or (max_updates is not None and updates >= max_updates):
                break
            wait = (_seconds_until(run_at) if run_at else period_sec) if ok else retry_sec
            (sleep_fn or stop_event.wait)(wait)
    except KeyboardInterrupt:
        pass
    return result


def start_live_updates(stockname, horizon="week", run_at=None, on_update=None):
    """
    Start the daily live loop in a background thread (handy for a frontend/server).
    Returns (thread, stop_event): call stop_event.set() to stop it. The thread is a daemon,
    so it also ends when the program is turned off.
    """
    stop_event = threading.Event()
    thread = threading.Thread(
        target=live_update, daemon=True,
        kwargs=dict(stockname=stockname, live=True, horizon=horizon, run_at=run_at,
                    on_update=on_update, stop_event=stop_event),
    )
    thread.start()
    return thread, stop_event
