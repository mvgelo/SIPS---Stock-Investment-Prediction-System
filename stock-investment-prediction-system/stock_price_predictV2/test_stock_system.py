import numpy as np
import pandas as pd

import database
import stock_api
from display import display_past_record_prediction, display_prediction
from generate_sample_data import generate

# ----------------------------- settings you edit ------------------------------ #
OFFLINE_MODE = False
TEST_DB = "test_stock_system.db"       # real-data tests. Offline mode automatically uses "<name>_offline.db"
                                       # so synthetic prices can never mix with real ones
STOCK = "NVDA"
HORIZON = "week"                        # "week", "month" "2-month", "year": how far ahead to forecast and show
LIVE_CYCLES = 3                        # how many daily updates the live test runs
LIVE_TEST_PERIOD_SEC = 2               # real systems use 86400 (one day); shortened only for this test
SHOW_CHART = True                     # True -> chart windows: one per past prediction + the live chart
CSV_TO_IMPORT = None                   # e.g. "NVDA.csv" to test import_csv_to_dataset
PAST_START, PAST_END = "2020-01-01", "2025-12-31"    # range for past_record_predict
PAST_SORTED_BY = "months"                 # "days", "months", "years" or "all" (runs the three)
TESTS_TO_RUN = ["accounts", "dataset", "prediction", "guard", "live"]
                                       # e.g. ["past"] runs ONLY the past-data prediction test
# ------------------------------------------------------------------------------ #

_rng = np.random.default_rng(7)


_hidden_days = 0                        # newest rows hidden until a "new day" arrives


def _advance_fake_day():
    global _hidden_days
    _hidden_days = max(0, _hidden_days - 1)


def _fake_download(ticker, start, end):
    """Stand-in for yfinance: deterministic history, the newest bar jitters per call."""
    seed = sum(ord(c) for c in ticker)
    df = generate(num_days=1400, start_price=50.0, ticker=ticker, seed=seed)
    df = df[["Date", "Open", "High", "Low", "Close", "Volume"]].copy()
    if _hidden_days:
        df = df.iloc[:-_hidden_days]
    df.loc[df.index[-1], "Close"] *= 1 + _rng.normal(0, 0.003)
    mask = (df["Date"] >= pd.Timestamp(start)) & (df["Date"] < pd.Timestamp(end))
    return df[mask].reset_index(drop=True)


def setup():
    global _hidden_days
    _hidden_days = LIVE_CYCLES + 2
    database.DB_PATH = TEST_DB.replace(".db", "_offline.db") if OFFLINE_MODE else TEST_DB
    if OFFLINE_MODE:
        stock_api._download_yf = _fake_download
    database.init_db()


def test_accounts_and_wanted_list():
    print("\n--- accounts + wanted list ---")
    name = f"tester_{np.random.randint(1_000_000)}"
    acc = stock_api.create_account(name, "secret123")
    assert acc is not None
    assert stock_api.login(name, "secret123") == acc
    assert stock_api.login(name, "wrong-password") is None
    try:
        stock_api.create_account(name, "secret123")
        raise AssertionError("duplicate name should be rejected")
    except ValueError:
        pass

    assert stock_api.add_wanted_stock(acc, "nvda") is True
    assert stock_api.add_wanted_stock(acc, "NVDA") is False         # already there
    stock_api.add_wanted_stock(acc, "INTC")
    assert stock_api.get_wanted_list(acc) == ["INTC", "NVDA"]
    assert stock_api.remove_wanted_stock(acc, "INTC") is True
    assert stock_api.get_wanted_list(acc) == ["NVDA"]

    try:                                                            # SQL-injection style input
        stock_api.add_wanted_stock(acc, "NVDA'; DROP TABLE accounts;--")
        raise AssertionError("bad symbol should be rejected")
    except ValueError:
        pass
    assert stock_api.login(name, "secret123") == acc                # table still there

    with database.connect() as conn:                                # password not stored in plain text
        stored = conn.execute("SELECT password FROM accounts WHERE accID=?", (acc,)).fetchone()[0]
    assert "secret123" not in stored
    print("OK")


def test_dataset():
    print("\n--- get_yfinance_dataset ---")
    first = stock_api.get_yfinance_dataset(STOCK)                    # defaults: 5y back -> latest
    print(f"first call : {len(first)} rows, inserted {first.attrs['inserted']}, "
          f"skipped {first.attrs['skipped']}")
    again = stock_api.get_yfinance_dataset(STOCK)                    # same range again
    print(f"second call: {len(again)} rows, inserted {again.attrs['inserted']}, "
          f"skipped {again.attrs['skipped']}")
    assert again.attrs["inserted"] == 0 and len(again) == len(first)  # nothing duplicated

    months = stock_api.get_yfinance_dataset(STOCK, "2023-01-01", "2023-12-31", "months")
    years = stock_api.get_yfinance_dataset(STOCK, sorted_by="years")
    print(f"sorted by months (2023): {len(months)} rows | by years (5y): {len(years)} rows")
    assert len(months) <= 12 and months["Date"].is_monotonic_increasing
    print(months.head(3).to_string(index=False))

    if CSV_TO_IMPORT:
        print("csv import:", stock_api.import_csv_to_dataset(STOCK, CSV_TO_IMPORT))
    print("OK")


def test_prediction():
    print("\n--- predict_stock + display_prediction (current -> next week) ---")
    result = stock_api.predict_stock(STOCK, HORIZON)
    ts = [p["timestamp"] for p in result["past_month"]] + [f["timestamp"] for f in result["forecast"]]
    assert ts == sorted(ts)                                          # sorted by seconds
    assert len(result["forecast"]) == stock_api.HORIZONS[HORIZON]
    display_prediction(result)                                       # display is a separate step
    print("OK")


def test_past_record_predict():
    print("\n--- past_record_predict (no updating) ---")
    # make sure the stored data goes past PAST_END, so the actual result can be compared
    stock_api.get_yfinance_dataset(STOCK)                            # skips dates already stored
    rows_before = database.count_prices(STOCK)
    units = ("days", "months", "years") if PAST_SORTED_BY == "all" else (PAST_SORTED_BY,)
    for unit in units:
        res = stock_api.past_record_predict(STOCK, PAST_START, PAST_END, unit)
        display_past_record_prediction(res)
        if SHOW_CHART:
            from live_chart import plot_past_record_prediction
            plot_past_record_prediction(res)
        expected = pd.Timestamp(PAST_END) + pd.DateOffset(**{unit: 1})
        assert pd.Timestamp(res["target_date"]) >= expected          # 1 day/month/year after end_date
        assert pd.Timestamp(res["target_date"]) - expected < pd.Timedelta(days=5)
        assert res["trained_on_rows"] == len(database.get_prices(STOCK, PAST_START, PAST_END))
    assert database.count_prices(STOCK) == rows_before               # nothing was added or changed
    try:
        stock_api.past_record_predict(STOCK, PAST_START, PAST_END, "weeks")
        raise AssertionError("bad sorted_by should be rejected")
    except ValueError:
        pass
    if SHOW_CHART:
        import matplotlib.pyplot as plt
        plt.show()                                                   # waits until you close the windows
    print("OK")


def test_inconsistent_data_guard():
    """Offline only: mixed price levels in the database must be refused, and reset must fix it."""
    if not OFFLINE_MODE:
        return
    print("\n--- inconsistent data guard ---")
    ticker = "MIXED"
    old = _fake_download(ticker, "2020-01-01", "2100-01-01")
    old["Close"] *= 25                                               # pretend old rows are on another scale
    database.insert_prices(ticker, old)
    try:
        stock_api._fetch_latest(ticker)
        raise AssertionError("mixed data should be refused")
    except ValueError as exc:
        print("refused as expected:", str(exc)[:90], "...")
    assert stock_api.reset_stock_data(ticker) > 0
    assert database.count_prices(ticker) == 0
    print("OK")


def test_stationed_and_live():
    print("\n--- live_update(live=False) : stationed ---")

    def stationed(r):
        print(f"stationed: current {r['live_price']:.2f}, timing {r['timing']}")
        _advance_fake_day()                                          # simulate the next day arriving

    res = stock_api.live_update(STOCK, live=False, horizon=HORIZON, on_update=stationed)
    assert "live_price" in res

    print(f"\n--- live_update(live=True) : {LIVE_CYCLES} daily updates ---")
    seen = []

    def on_update(r):
        seen.append(r["live_price_date"])
        print(f"[day {len(seen)}] {r['live_price_date']} current {r['live_price']:.2f} | "
              f"check: {r['prediction_check']}")
        _advance_fake_day()

    stock_api.live_update(STOCK, live=True, horizon=HORIZON, period_sec=LIVE_TEST_PERIOD_SEC,
                          on_update=on_update, max_updates=LIVE_CYCLES)
    assert len(seen) == LIVE_CYCLES                                     # every update ran
    if OFFLINE_MODE:
        # the fake downloader reveals a new trading day per update, so these must hold.
        # With real yfinance the test cycles are seconds apart and see the SAME daily bar,
        # so duplicates are normal and expected until the next real trading day.
        assert len(set(seen)) == LIVE_CYCLES
        assert len(database.get_track_record(STOCK)) >= LIVE_CYCLES - 1
    else:
        print(f"(real data: {len(set(seen))} distinct trading day(s) seen across {LIVE_CYCLES} "
              f"updates - a new day only appears once the market has traded again)")
    display_prediction(stock_api.predict_stock(STOCK, HORIZON, auto_fetch=False))

    print("\n--- background loop can be stopped ---")
    thread, stop = stock_api.start_live_updates(STOCK, on_update=lambda r: None)
    import time
    time.sleep(8)
    stop.set()
    thread.join(timeout=30)
    assert not thread.is_alive()
    print("OK")


def test_live_chart():
    from live_chart import run_live_chart
    print("\n--- live chart ---")
    run_live_chart(STOCK, horizon=HORIZON, period_sec=LIVE_TEST_PERIOD_SEC, max_updates=LIVE_CYCLES)


if __name__ == "__main__":
    setup()
    steps = {
        "accounts": test_accounts_and_wanted_list,
        "dataset": test_dataset,
        "prediction": test_prediction,
        "past": test_past_record_predict,
        "guard": test_inconsistent_data_guard,
        "live": test_stationed_and_live,
    }
    for name in TESTS_TO_RUN:
        steps[name]()
    if SHOW_CHART and "live" in TESTS_TO_RUN:
        test_live_chart()
    print("\nAll tests passed.")