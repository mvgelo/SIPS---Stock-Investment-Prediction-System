# SIPS — Stock Investment Prediction System

Web app for the SRS: login, personal watchlist, stock history charts, ML price forecast with a
**Favorable / Neutral / Unfavorable** timing signal, USD→PHP conversion, and exportable PDF reports.

* **Backend:** Python (Flask)  **Frontend:** plain HTML/CSS/JS (no build step)  **Model:** `stock_price_predictV2/` (unchanged)

## Quick start

```bash
pip install -r requirements.txt
python run.py                                 # http://127.0.0.1:5000
```

Sign in with **`user` / `pass1234`**. That account is created automatically the first time the app starts
(no `manage.py` step), with the bundled NVDA sample data already on its watchlist so it works offline.
Change the username and/or password any time from the Account page; the app never recreates or resets the default login afterwards (even if you rename it).

* **More stocks:** type a ticker in the app (e.g. `AAPL`). The model downloads ~5 years of history from Yahoo Finance
  (`yfinance`, internet needed).
* **More accounts:** `python manage.py create-user NAME` (the UI has no sign-up page).
* **Different default login:** set `DEFAULT_USER` / `DEFAULT_PASSWORD` before the first start, or `CREATE_DEFAULT_USER=0` to
  turn the automatic account off (then create one with `manage.py`).

Other commands: `python manage.py list-users`, `import-csv TICKER path.csv`, `fetch TICKER`.

## Two people, two folders (how the work is split)

```
stock_price_predictV2/   ← the model. Owned by the model teammate. The app never edits it.
app/model_adapter.py     ← the ONLY file that imports the model (the "seam")
app/ …                   ← everything else: API, UI, reports, FX
```

**Model owner:** edit anything inside `stock_price_predictV2/` (features, algorithm, horizons, timing rule…),
then run the contract test:

```bash
python -m unittest tests.test_contract -v
```

It needs no internet and tells you whether the app can still use the model. If it fails, either the model
changed what it returns (the expected contract is documented at the top of `app/model_adapter.py`) or the
adapter needs a small update. Nothing else in the app should ever need to change.

**Using a different copy of the model:** `MODEL_DIR=/path/to/other/stock_price_predictV2 python run.py`

How the app runs the model without touching its files (all runtime settings, no source edits):
* the model's SQLite file is redirected to `instance/stock_system.db` (via the `STOCK_DB` variable its `database.py` already reads);
* its trained `.pkl/.gz` files are written to `instance/model_artifacts/` instead of the model's own `models/` folder;
* Python bytecode caching is switched off so no `__pycache__` appears inside the model folder.

Running the model on its own still works exactly as before (`cd stock_price_predictV2 && python test_stock_system.py`).

## What the app does with the model

| Screen | Calls | Notes |
|---|---|---|
| Watchlist | `get_wanted_list`, `get_prices`, cached `predict` | timing badges fill in one by one (the model runs ~2 s per stock, cached 30 min) |
| Stock Detail | `get_prices` | line / candlestick, 1W–All ranges, paginated table |
| Prediction Center | `live_update(live=False)` | current → next N days/weeks/months, past-month backtest, accuracy metrics, live track record |
| Reports | `predict` + `get_prices` | PDF via reportlab + matplotlib |

`live_update` pulls the latest bars from Yahoo, retrains and predicts. If Yahoo is unreachable the app falls back to
`predict_stock` on stored data and shows an amber "uses stored data" banner instead of failing.

## Behaviour worth knowing

* **Timing has three states.** The model returns `neutral` for moves within ±0.5%, so the UI shows Neutral as well as Favorable/Unfavorable.
* **Expected change** is measured at the last forecast day inside the chosen window. The verdict word is the model's own `timing` (±0.5% rule) for that same horizon.
* **Forecast length is chosen by the user:** a number plus days, weeks or months (1 day up to 365 days / 12 months) on the Prediction Center and Reports pages. The app converts the span to market days (weekdays inside the window, about 5 per 7 calendar days) and passes that integer to the model as `horizon`, so no model change was needed. The forecast is cut at the chosen end date. Forecasts longer than 90 days show a reliability warning. The chosen length is remembered while you move between pages (Watchlist, Stock, Prediction Center, Reports) and across a browser reload in the same tab; it resets to 1 week when you log out or sign in again.
* **USD→PHP:** live rate from frankfurter (ECB data), cached 6 h; falls back to `USD_PHP_RATE` (default 61.82). Shown in the top bar chip.
* **Accounts** are created with `manage.py` (the SRS defines login only). Passwords are PBKDF2-hashed by the model's `database.py`.
* **"Predicted vs actual — past month" is a real calendar month.** On Oct 27 it covers Sep 27 → Oct 27 (every trading day inside it, and the accuracy metrics are computed on exactly those days). This needed one small change in the model: `predict_stock` in `stock_price_predictV2/stock_api.py` now backtests `BACKTEST_MONTHS = 1` calendar month back from the last stored date instead of a fixed 21 rows (3 changed lines + the constant; `git diff`-style summary is at the top of that function's docstring). The Stock page ranges 1W/1M/3M/6M/1Y are calendar ranges too (1M on Oct 27 = Sep 27 → Oct 27).
* **Charts are daily:** the Forecast and "Predicted vs actual — past month" charts (and the same two charts in the PDFs) have a tick for every calendar day. The model only has trading days, so weekends and holidays are bridged by a straight line with no marker; hovering any of those days still works and says "Market closed" with the last close. Every chart that shows prices over time (Stock page line/candlestick, Forecast, Predicted vs actual) behaves this way.
* **Title Case labels:** labels, headings, buttons, tabs and legends capitalise every word (`titleCase()` in `app/static/js/util.js`, `title_case()` in `app/reports.py`); descriptions and messages stay as sentences.
* **Prediction runs on demand:** changing the forecast length (number or days/weeks/months) only updates the controls and highlights **Run Prediction**; the model runs when you click it (or press Enter in the number box). Opening the page, or switching stock, runs once with the current length.
* **Loading states:** every page that waits for data shows a skeleton placeholder shaped like the finished page (Watchlist table and timing badges, Stock Detail header/chart/table, Prediction Center, Reports list/preview, and the first app load) instead of a blank screen.
* **Weekends and holidays:** hover any day on a chart to see it; non-trading days say "Market Closed" with the last close. The PDF reports keep a one-line footnote about skipped dates (their charts can't be hovered); remove `_note()` calls in `app/reports.py` to drop it.
* **Sessions** time out after 15 min of inactivity (`SESSION_MINUTES`), with a 60-second warning dialog.
* **Data isolation:** every stock, history, prediction and report endpoint is restricted to the signed-in user's own watchlist/reports.

## Configuration (environment variables)

| Variable | Default | Purpose |
|---|---|---|
| `HOST`, `PORT` | `127.0.0.1`, `5000` | where to listen |
| `APP_DATA_DIR` | `./instance` | databases, PDFs, trained-model files |
| `MODEL_DIR` | `./stock_price_predictV2` | which model copy to use |
| `DEFAULT_USER`, `DEFAULT_PASSWORD` | `user`, `pass1234` | login created on first start |
| `CREATE_DEFAULT_USER` | `1` | `0` disables the automatic account |
| `SESSION_MINUTES` | `15` | inactivity timeout |
| `USD_PHP_RATE` | `61.82` | fallback conversion rate |
| `PREDICTION_CACHE_SECONDS` | `1800` | how long a prediction is reused |
| `SECRET_KEY` | generated in `instance/` | session signing key |

## Project layout

```
run.py  manage.py  requirements.txt
app/
  config.py          settings (imported first; wires the model to the data folder)
  model_adapter.py   ← the only bridge to the model
  server.py          Flask routes (/api/…)
  reports.py         PDF generation
  fx.py  appdb.py    exchange rate · report index
  static/            index.html, css/app.css, js/ (api, charts, ui, util, main, pages/*)
tests/test_contract.py
stock_price_predictV2/   (teammate's model, untouched)
```

## Production notes

`python run.py` uses Flask's built-in server, which is fine for a class demo. For a real deployment use a WSGI server
(`pip install waitress`, then `waitress-serve --call app:create_app`), serve over HTTPS and set a fixed `SECRET_KEY`.
Predictions are statistical estimates, not financial advice.
