"""
Contract + smoke tests. Run from the project root:

    python -m unittest tests.test_contract -v

Purpose: after the model owner changes anything inside stock_price_predictV2/, run this to see
whether the web app can still talk to it. If a test fails, either the model broke its contract
(see the docstring at the top of app/model_adapter.py) or app/model_adapter.py needs a small update.

No internet is needed: Yahoo downloads are stubbed out and the bundled NVDA.csv is used.
"""
import os
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
_TMP = tempfile.mkdtemp(prefix="sips_test_")
os.environ["APP_DATA_DIR"] = _TMP                     # must be set before importing the app

from app import config, create_app, fx, model_adapter as model  # noqa: E402

H = {"X-Requested-With": "fetch"}
EXPECTED_RESULT_KEYS = {"stock", "horizon", "last_date", "last_close", "past_month", "forecast", "metrics", "timing",
                        "generated_at", "live_price", "live_price_date", "updated_at", "track_record", "prediction_check"}


def _offline(*_a, **_k):
    raise ConnectionError("network disabled in tests")


class ParseHorizon(unittest.TestCase):
    def test_units_and_labels(self):
        self.assertEqual(model.parse_horizon(1, "week"), (7, "next 1 week"))
        self.assertEqual(model.parse_horizon("2", "Weeks"), (14, "next 2 weeks"))
        self.assertEqual(model.parse_horizon(3, "months"), (90, "next 3 months"))
        self.assertEqual(model.parse_horizon(1, "days"), (1, "next 1 day"))

    def test_trading_day_count(self):
        from datetime import date
        friday = date(2026, 9, 25)
        self.assertEqual(model._trading_days(friday, 1), 1)      # Saturday -> still at least one step
        self.assertEqual(model._trading_days(friday, 7), 5)      # Sat..Fri contains 5 weekdays
        self.assertEqual(model._trading_days(date(2026, 9, 21), 7), 5)


class ModelContract(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        model._api._download_yf = _offline            # runtime stub only, the model file is untouched
        fx._fetch = lambda: None
        model.init()
        model.import_csv("NVDA", str(config.MODEL_DIR / "data" / "NVDA.csv"))

    def test_functions_the_app_relies_on_exist(self):
        for name in ("create_account", "login", "add_wanted_stock", "remove_wanted_stock", "get_wanted_list",
                     "get_yfinance_dataset", "live_update", "predict_stock", "import_csv_to_dataset", "MIN_ROWS"):
            self.assertTrue(hasattr(model._api, name), f"stock_api.{name} is missing")
        for name in ("init_db", "normalize_ticker", "get_prices", "count_prices", "get_track_record", "connect", "_hash_password"):
            self.assertTrue(hasattr(model._db, name), f"database.{name} is missing")

    def test_model_result_shape(self):
        res = model._api.predict_stock("NVDA", "week", auto_fetch=False, save_model=False)
        self.assertLessEqual(EXPECTED_RESULT_KEYS - {"live_price", "live_price_date", "updated_at", "track_record", "prediction_check"}, set(res))
        self.assertIn(res["timing"], ("favorable", "neutral", "unfavorable"))
        self.assertTrue(res["forecast"] and res["past_month"])
        self.assertEqual(set(res["metrics"]), {"mae", "mape", "naive_mape", "directional_accuracy"})
        for f in res["forecast"]:
            self.assertEqual(set(f) >= {"date", "predicted"}, True)

    def test_past_month_is_a_real_calendar_month(self):
        import pandas as pd
        res = model._api.predict_stock("NVDA", 5, auto_fetch=False, save_model=False)
        last = pd.Timestamp(res["last_date"])
        start = last - pd.DateOffset(months=1)
        stored = model.raw_prices("NVDA")
        expected = [d.strftime("%Y-%m-%d") for d in stored[(stored["Date"] >= start) & (stored["Date"] <= last)]["Date"]]
        self.assertEqual([r["date"] for r in res["past_month"]], expected,
                         "past_month must hold every trading day from (last date - 1 calendar month) to the last date")

    def test_payload_carries_the_month_window_and_calendar_ranges(self):
        import pandas as pd
        p = model.predict("NVDA", 1, "weeks", refresh=True)
        w = p["month_window"]
        self.assertEqual(pd.Timestamp(w["start"]), pd.Timestamp(p["past_month"][-1]["date"]) - pd.DateOffset(months=1))
        self.assertTrue(all(w["start"] <= r["date"] <= w["end"] for r in p["past_month"]))
        last = model.raw_prices("NVDA")["Date"].iloc[-1]
        for rng, off in (("1W", pd.DateOffset(days=7)), ("1M", pd.DateOffset(months=1)), ("3M", pd.DateOffset(months=3)), ("1Y", pd.DateOffset(years=1))):
            rows = model.history("NVDA", rng)
            self.assertGreaterEqual(pd.Timestamp(rows[0]["date"]), last - off)
            self.assertLess(pd.Timestamp(rows[0]["date"]) - (last - off), pd.Timedelta(days=5), f"{rng} starts too late")
            self.assertEqual(rows[-1]["date"], last.strftime("%Y-%m-%d"))

    def test_stale_history_is_backfilled_before_predicting(self):
        """Stored data weeks behind -> the missing days are downloaded first, so there is no hole in the history."""
        import pandas as pd
        model.import_csv("GAPT", str(config.MODEL_DIR / "data" / "NVDA.csv"))          # ends 2026-09-23, i.e. stale
        before = model.raw_prices("GAPT")["Date"].iloc[-1]
        last_close = float(model.raw_prices("GAPT")["Close"].iloc[-1])
        calls = []

        def fake_download(ticker, start, end):                                          # stands in for Yahoo Finance
            calls.append((pd.Timestamp(start), pd.Timestamp(end)))
            days = pd.bdate_range(pd.Timestamp(start), pd.Timestamp(end) - pd.Timedelta(days=1))
            px = [last_close * (1 + 0.001 * i) for i in range(len(days))]
            return pd.DataFrame({"Date": days, "Open": px, "High": px, "Low": px, "Close": px, "Volume": 1_000_000})

        real = model._api._download_yf
        model._api._download_yf = fake_download
        try:
            p = model.predict("GAPT", 1, "weeks", refresh=True)
        finally:
            model._api._download_yf = real
        stored = model.raw_prices("GAPT")["Date"]
        self.assertGreater(stored.iloc[-1], before, "gap was not filled")
        self.assertLessEqual((pd.Timestamp.today().normalize() - stored.iloc[-1]).days, 4)
        missing = pd.bdate_range(before + pd.Timedelta(days=1), stored.iloc[-1]).difference(pd.DatetimeIndex(stored))
        self.assertEqual(len(missing), 0, f"holes left in the history: {list(missing[:5])}")
        self.assertFalse(p["stale"])
        self.assertTrue(calls and calls[0][0] <= before, "backfill should start at the last stored day")

    def test_adapter_prediction_payload(self):
        p = model.predict("NVDA", 1, "weeks", refresh=True)
        for key in ("ticker", "current", "forecast", "end", "expected_move_pct", "timing", "past_month", "metrics", "updated_at", "stale"):
            self.assertIn(key, p)
        self.assertTrue(p["stale"], "offline run should fall back to stored data and flag it")
        self.assertLess(len(p["forecast"]), 8)

    def test_model_runs_inside_app_time_budget(self):
        import time
        t = time.time()
        model.predict("NVDA", 1, "weeks", refresh=True)
        self.assertLess(time.time() - t, 10, "SRS NFR-PERF02: prediction must finish within 10 seconds")


class AppFlow(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        model._api._download_yf = _offline
        fx._fetch = lambda: None
        model.init()
        model.import_csv("NVDA", str(config.MODEL_DIR / "data" / "NVDA.csv"))
        cls.app = create_app()
        model.create_account("alice", "alicepass")
        model.create_account("bob", "bobpass1")
        model.create_account("carol", "carolpass1")

    def setUp(self):                                       # every test starts with empty watchlists
        for name in ("alice", "bob"):
            acc = [a["accID"] for a in model.list_accounts() if a["name"] == name][0]
            for t in model.watchlist(acc):
                model.remove_stock(acc, t)

    def client(self, user, pw):
        c = self.app.test_client()
        r = c.post("/api/login", json={"username": user, "password": pw}, headers=H)
        self.assertEqual(r.status_code, 200, r.get_json())
        return c

    def test_login_required_and_csrf(self):
        c = self.app.test_client()
        self.assertEqual(c.get("/api/watchlist").status_code, 401)
        self.assertEqual(c.post("/api/login", json={"username": "alice", "password": "alicepass"}).status_code, 403)
        self.assertEqual(c.post("/api/login", json={"username": "alice", "password": "nope"}, headers=H).status_code, 401)

    def test_watchlist_history_prediction_report(self):
        c = self.client("alice", "alicepass")
        self.assertEqual(c.post("/api/watchlist", json={"ticker": "nvda"}, headers=H).status_code, 201)
        self.assertEqual(c.post("/api/watchlist", json={"ticker": "NVDA"}, headers=H).status_code, 200)   # duplicate, not an error
        self.assertEqual([i["ticker"] for i in c.get("/api/watchlist").get_json()["items"]], ["NVDA"])
        h = c.get("/api/stocks/NVDA/history?range=3M").get_json()
        self.assertGreater(len(h["rows"]), 30)
        self.assertEqual(set(h["rows"][0]), {"date", "open", "high", "low", "close", "volume"})
        p = c.get("/api/stocks/NVDA/prediction?horizon=week").get_json()
        self.assertIn(p["timing"], ("favorable", "neutral", "unfavorable"))
        for typ in ("prediction", "trend"):
            r = c.post("/api/reports", json={"ticker": "NVDA", "type": typ, "amount": 2, "unit": "weeks"}, headers=H)
            self.assertEqual(r.status_code, 201, r.get_json())
            pdf = c.get(f"/api/reports/{r.get_json()['id']}/pdf")
            self.assertEqual(pdf.status_code, 200)
            self.assertTrue(pdf.data.startswith(b"%PDF"))
        self.assertTrue(c.delete("/api/watchlist/NVDA", headers=H).get_json()["removed"])

    def test_custom_forecast_length(self):
        from datetime import date, timedelta
        c = self.client("alice", "alicepass")
        c.post("/api/watchlist", json={"ticker": "NVDA"}, headers=H)
        for amount, unit, days, label in ((3, "days", 3, "next 3 days"), (2, "weeks", 14, "next 2 weeks"),
                                          (1, "months", 30, "next 1 month"), (365, "days", 365, "next 365 days")):
            r = c.get(f"/api/stocks/NVDA/prediction?amount={amount}&unit={unit}")
            self.assertEqual(r.status_code, 200, r.get_json())
            p = r.get_json()
            self.assertEqual((p["days"], p["horizon_label"]), (days, label))
            cur = date.fromisoformat(p["current"]["date"])
            last = date.fromisoformat(p["forecast"][-1]["date"])
            self.assertLessEqual(last, cur + timedelta(days=days))
            self.assertGreaterEqual(last, cur + timedelta(days=days - 4), "forecast should reach the end of the chosen window")
            self.assertTrue(all(date.fromisoformat(f["date"]).weekday() < 5 for f in p["forecast"]), "trading days only")

    def test_forecast_length_validation(self):
        c = self.client("alice", "alicepass")
        c.post("/api/watchlist", json={"ticker": "NVDA"}, headers=H)
        for q in ("amount=0&unit=days", "amount=-2&unit=weeks", "amount=366&unit=days", "amount=13&unit=months",
                  "amount=abc&unit=days", "amount=2&unit=years", "amount=1.5&unit=weeks"):
            self.assertEqual(c.get(f"/api/stocks/NVDA/prediction?{q}").status_code, 400, q)
        self.assertEqual(c.post("/api/reports", json={"ticker": "NVDA", "type": "trend", "amount": 0, "unit": "days"}, headers=H).status_code, 400)

    def test_watchlist_timing_call_succeeds(self):         # the badge request the Watchlist page sends
        c = self.client("alice", "alicepass")
        c.post("/api/watchlist", json={"ticker": "NVDA"}, headers=H)
        r = c.get("/api/stocks/NVDA/prediction?amount=1&unit=weeks&refresh=0")
        self.assertEqual(r.status_code, 200, r.get_json())
        self.assertIn(r.get_json()["timing"], ("favorable", "neutral", "unfavorable"))
        self.assertEqual(c.get("/api/stocks/NVDA/prediction?amount=week&unit=weeks").status_code, 400)
        self.assertIn(model.cached_timing("NVDA"), ("favorable", "neutral", "unfavorable"))   # cache key matches the default length

    def test_data_isolation_between_users(self):          # SRS SEC-02
        a, b = self.client("alice", "alicepass"), self.client("bob", "bobpass1")
        a.post("/api/watchlist", json={"ticker": "NVDA"}, headers=H)
        self.assertEqual(b.get("/api/watchlist").get_json()["items"], [])
        self.assertEqual(b.get("/api/stocks/NVDA/history").status_code, 403)
        rid = a.post("/api/reports", json={"ticker": "NVDA", "type": "trend"}, headers=H).get_json()["id"]
        self.assertEqual(b.get(f"/api/reports/{rid}/pdf").status_code, 404)
        self.assertEqual(b.get("/api/reports").get_json()["items"], [])

    def test_input_validation(self):                       # SRS SEC-03
        c = self.client("alice", "alicepass")
        for bad in ("'; DROP TABLE prices;--", "<script>", "A" * 40, ""):
            self.assertIn(c.post("/api/watchlist", json={"ticker": bad}, headers=H).status_code, (400, 422))
        self.assertEqual(c.get("/api/stocks/%27%3B--/history").status_code, 400)

    def test_password_hashed_not_plain(self):               # SRS SEC-01
        with model._db.connect() as conn:
            stored = conn.execute("SELECT password FROM accounts WHERE name='alice'").fetchone()[0]
        self.assertTrue(stored.startswith("pbkdf2$") and "alicepass" not in stored)

    def test_default_account_exists_out_of_the_box(self):   # no manage.py needed
        c = self.client("user", "pass1234")
        self.assertEqual(c.get("/api/me").get_json()["user"]["name"], "user")
        self.assertIn("NVDA", [i["ticker"] for i in c.get("/api/watchlist").get_json()["items"]])

    def test_default_account_is_not_reset_on_restart(self):
        acc = model.login("user", "pass1234")
        self.assertIsNotNone(acc)
        model.change_password(acc, "pass1234", "changed-pw1")
        try:
            model.ensure_default_account()                 # what every app start does
            self.assertIsNone(model.login("user", "pass1234"))
            self.assertIsNotNone(model.login("user", "changed-pw1"))
        finally:
            model.change_password(acc, "changed-pw1", "pass1234")

    def test_change_username(self):
        c = self.client("carol", "carolpass1")
        url = "/api/account/username"
        self.assertEqual(c.post(url, json={"username": "carol2", "password": "wrong"}, headers=H).status_code, 422)
        self.assertEqual(c.post(url, json={"username": "ab", "password": "carolpass1"}, headers=H).status_code, 422)
        self.assertEqual(c.post(url, json={"username": "User", "password": "carolpass1"}, headers=H).status_code, 422)   # taken (any case)
        r = c.post(url, json={"username": "carol2", "password": "carolpass1"}, headers=H)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(c.get("/api/me").get_json()["user"]["name"], "carol2")
        self.assertIsNone(model.login("carol", "carolpass1"))
        self.assertIsNotNone(model.login("carol2", "carolpass1"))
        c.post(url, json={"username": "carol", "password": "carolpass1"}, headers=H)

    def test_renamed_default_account_is_not_recreated(self):
        acc = model.login("user", "pass1234")
        model.change_username(acc, "boss", "pass1234")
        try:
            model.ensure_default_account()                 # what every app start does
            self.assertIsNone(model.login("user", "pass1234"))
            self.assertIsNotNone(model.login("boss", "pass1234"))
        finally:
            model.change_username(acc, "user", "pass1234")

    def test_change_password(self):
        c = self.client("bob", "bobpass1")
        self.assertEqual(c.post("/api/account/password", json={"current": "wrong", "new": "newpass99"}, headers=H).status_code, 422)
        self.assertEqual(c.post("/api/account/password", json={"current": "bobpass1", "new": "newpass99"}, headers=H).status_code, 200)
        self.assertIsNotNone(model.login("bob", "newpass99"))
        c.post("/api/account/password", json={"current": "newpass99", "new": "bobpass1"}, headers=H)


if __name__ == "__main__":
    unittest.main()
