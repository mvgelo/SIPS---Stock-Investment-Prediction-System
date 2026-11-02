import hashlib
import hmac
import os
import re
import sqlite3
from contextlib import contextmanager

import pandas as pd

DB_PATH = os.environ.get(
    "STOCK_DB", os.path.join(os.path.dirname(os.path.abspath(__file__)), "stock_system.db")
)

_PBKDF2_ITERATIONS = 200_000
_TICKER_RE = re.compile(r"^[A-Z0-9.\-^=]{1,15}$")


@contextmanager
def connect():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db():
    """Create all tables if they don't exist yet. Safe to call repeatedly."""
    with connect() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS accounts (
                accID    INTEGER PRIMARY KEY AUTOINCREMENT,
                name     TEXT NOT NULL UNIQUE,
                password TEXT NOT NULL            -- salted hash, never plain text
            );

            CREATE TABLE IF NOT EXISTS wanted_list (
                listID     INTEGER PRIMARY KEY AUTOINCREMENT,
                accID      INTEGER NOT NULL REFERENCES accounts(accID) ON DELETE CASCADE,
                stock_name TEXT NOT NULL,
                UNIQUE (accID, stock_name)
            );

            CREATE TABLE IF NOT EXISTS prices (
                ticker TEXT NOT NULL,
                date   TEXT NOT NULL,             -- YYYY-MM-DD
                open   REAL,
                high   REAL,
                low    REAL,
                close  REAL NOT NULL,
                volume INTEGER,
                PRIMARY KEY (ticker, date)
            );

            CREATE TABLE IF NOT EXISTS predictions (   -- every forecast the live loop makes
                ticker      TEXT NOT NULL,
                made_on     TEXT NOT NULL,             -- date of the last bar the forecast used
                target_date TEXT NOT NULL,
                predicted   REAL NOT NULL,
                PRIMARY KEY (ticker, made_on, target_date)
            );
            """
        )


# --------------------------------------------------------------------------- #
# helpers
# --------------------------------------------------------------------------- #
def normalize_ticker(stock_name):
    t = str(stock_name).strip().upper()
    if not _TICKER_RE.match(t):
        raise ValueError(f"Invalid stock symbol: {stock_name!r}")
    return t


def _hash_password(password, salt=None):
    salt = salt or os.urandom(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, _PBKDF2_ITERATIONS)
    return f"pbkdf2${_PBKDF2_ITERATIONS}${salt.hex()}${digest.hex()}"


def _check_password(password, stored):
    try:
        _, iters, salt_hex, digest_hex = stored.split("$")
        digest = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt_hex), int(iters))
        return hmac.compare_digest(digest.hex(), digest_hex)
    except (ValueError, AttributeError):
        return False


# --------------------------------------------------------------------------- #
# accounts
# --------------------------------------------------------------------------- #
def create_account(name, password):
    """Create an account and return its accID. Raises ValueError on bad/duplicate input."""
    name = (name or "").strip()
    if not name:
        raise ValueError("Name cannot be empty.")
    if len(password or "") < 6:
        raise ValueError("Password must be at least 6 characters.")
    try:
        with connect() as conn:
            cur = conn.execute(
                "INSERT INTO accounts (name, password) VALUES (?, ?)",
                (name, _hash_password(password)),
            )
            return cur.lastrowid
    except sqlite3.IntegrityError:
        raise ValueError(f"An account named {name!r} already exists.")


def verify_login(name, password):
    """Return the accID if name/password match, otherwise None."""
    with connect() as conn:
        row = conn.execute(
            "SELECT accID, password FROM accounts WHERE name = ?", ((name or "").strip(),)
        ).fetchone()
    if row and _check_password(password or "", row["password"]):
        return row["accID"]
    return None


# --------------------------------------------------------------------------- #
# wanted list
# --------------------------------------------------------------------------- #
def add_wanted_stock(accID, stock_name):
    """Add a stock to the account's wanted list. Returns True if added, False if already there."""
    ticker = normalize_ticker(stock_name)
    try:
        with connect() as conn:
            cur = conn.execute(
                "INSERT OR IGNORE INTO wanted_list (accID, stock_name) VALUES (?, ?)",
                (accID, ticker),
            )
            return cur.rowcount > 0
    except sqlite3.IntegrityError:
        raise ValueError(f"No account with accID {accID}.")


def remove_wanted_stock(accID, stock_name):
    """Remove a stock from the account's wanted list. Returns True if something was removed."""
    ticker = normalize_ticker(stock_name)
    with connect() as conn:
        cur = conn.execute(
            "DELETE FROM wanted_list WHERE accID = ? AND stock_name = ?", (accID, ticker)
        )
        return cur.rowcount > 0


def get_wanted_list(accID):
    with connect() as conn:
        rows = conn.execute(
            "SELECT stock_name FROM wanted_list WHERE accID = ? ORDER BY stock_name", (accID,)
        ).fetchall()
    return [r["stock_name"] for r in rows]


# --------------------------------------------------------------------------- #
# price datasets
# --------------------------------------------------------------------------- #
def _price_rows(ticker, df):
    d = df.copy()
    d["Date"] = pd.to_datetime(d["Date"]).dt.strftime("%Y-%m-%d")
    d = d.dropna(subset=["Close"])
    for col in ("Open", "High", "Low"):
        if col not in d.columns:
            d[col] = d["Close"]
    if "Volume" not in d.columns:
        d["Volume"] = 0
    d["Volume"] = d["Volume"].fillna(0)
    return [
        (ticker, r.Date, float(r.Open), float(r.High), float(r.Low), float(r.Close), int(r.Volume))
        for r in d.itertuples(index=False)
    ]


def insert_prices(ticker, df):
    """
    Insert rows, skipping any (ticker, date) that already exists.
    Returns (inserted, skipped).
    """
    rows = _price_rows(ticker, df)
    with connect() as conn:
        before = conn.total_changes
        conn.executemany(
            "INSERT OR IGNORE INTO prices (ticker, date, open, high, low, close, volume) "
            "VALUES (?, ?, ?, ?, ?, ?, ?)",
            rows,
        )
        inserted = conn.total_changes - before
    return inserted, len(rows) - inserted


def upsert_prices(ticker, df):
    """
    Like insert_prices, but OVERWRITES existing dates. Used only for the live refresh,
    because today's bar keeps changing while the market is open.
    """
    rows = _price_rows(ticker, df)
    with connect() as conn:
        conn.executemany(
            "INSERT INTO prices (ticker, date, open, high, low, close, volume) "
            "VALUES (?, ?, ?, ?, ?, ?, ?) "
            "ON CONFLICT(ticker, date) DO UPDATE SET open=excluded.open, high=excluded.high, "
            "low=excluded.low, close=excluded.close, volume=excluded.volume",
            rows,
        )
    return len(rows)


def get_prices(ticker, start=None, end=None):
    """Return the stored dataset as a DataFrame sorted ascending by date."""
    sql = "SELECT date, open, high, low, close, volume FROM prices WHERE ticker = ?"
    params = [ticker]
    if start is not None:
        sql += " AND date >= ?"
        params.append(pd.Timestamp(start).strftime("%Y-%m-%d"))
    if end is not None:
        sql += " AND date <= ?"
        params.append(pd.Timestamp(end).strftime("%Y-%m-%d"))
    sql += " ORDER BY date ASC"
    with connect() as conn:
        rows = conn.execute(sql, params).fetchall()
    df = pd.DataFrame(
        [tuple(r) for r in rows], columns=["Date", "Open", "High", "Low", "Close", "Volume"]
    )
    df["Date"] = pd.to_datetime(df["Date"])
    return df


def count_prices(ticker):
    with connect() as conn:
        return conn.execute("SELECT COUNT(*) FROM prices WHERE ticker = ?", (ticker,)).fetchone()[0]


# --------------------------------------------------------------------------- #
# saved forecasts (prediction vs actual track record)
# --------------------------------------------------------------------------- #
def save_predictions(ticker, made_on, rows):
    """rows = [(target_date 'YYYY-MM-DD', predicted_price), ...]. Re-running the same day replaces."""
    with connect() as conn:
        conn.executemany(
            "INSERT OR REPLACE INTO predictions (ticker, made_on, target_date, predicted) "
            "VALUES (?, ?, ?, ?)",
            [(ticker, str(made_on), str(d), float(p)) for d, p in rows],
        )


def get_track_record(ticker, days=10):
    """
    The last `days` stored trading days that have a forecast made BEFORE that day,
    as [{date, predicted, actual, error_pct}, ...] oldest -> newest.
    """
    with connect() as conn:
        rows = conn.execute(
            """
            SELECT p.date AS date, p.close AS actual,
                   (SELECT pr.predicted FROM predictions pr
                     WHERE pr.ticker = p.ticker AND pr.target_date = p.date AND pr.made_on < p.date
                     ORDER BY pr.made_on DESC LIMIT 1) AS predicted
            FROM prices p WHERE p.ticker = ?
            ORDER BY p.date DESC LIMIT ?
            """,
            (ticker, days),
        ).fetchall()
    out = [
        {"date": r["date"], "actual": r["actual"], "predicted": r["predicted"],
         "error_pct": (r["predicted"] - r["actual"]) / r["actual"] * 100}
        for r in rows if r["predicted"] is not None
    ]
    return out[::-1]


def reset_stock_data(ticker):
    """Delete everything stored for one ticker (prices + saved forecasts). Returns rows removed."""
    with connect() as conn:
        n = conn.execute("DELETE FROM prices WHERE ticker = ?", (ticker,)).rowcount
        conn.execute("DELETE FROM predictions WHERE ticker = ?", (ticker,))
    return n
