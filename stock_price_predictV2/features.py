import numpy as np
import pandas as pd

RET_LAGS = [1, 2, 3, 5, 10]
MA_WINDOWS = [5, 10, 20, 50]
MIN_HISTORY = 60  # rows needed before a feature row can be built


def _rsi(series, window=14):
    delta = series.diff()
    gain = delta.clip(lower=0).rolling(window).mean()
    loss = (-delta.clip(upper=0)).rolling(window).mean()
    rs = gain / loss.replace(0, np.nan)
    return (100 - 100 / (1 + rs)).fillna(50)


def load_price_csv(path):
    """Load a CSV with at least Date + Close columns, sorted ascending by date."""
    df = pd.read_csv(path)
    cols = {c.lower(): c for c in df.columns}
    date_col = cols.get("date")
    close_col = cols.get("close") or cols.get("adj close") or cols.get("adj_close")
    if date_col is None or close_col is None:
        raise ValueError(
            "CSV must contain a 'Date' column and a 'Close' (or 'Adj Close') column. "
            f"Found columns: {list(df.columns)}"
        )
    df = df.rename(columns={date_col: "Date", close_col: "Close"})
    df["Date"] = pd.to_datetime(df["Date"])
    df = df.sort_values("Date").drop_duplicates("Date").reset_index(drop=True)
    if "Volume" not in df.columns:
        df["Volume"] = 0
    return df[["Date", "Close", "Volume"]]


def _scale_free_features(close, volume):
    """
    Features computed from price/volume history ending at the LAST element of
    each series. Everything is a ratio or return, so it does not depend on the
    absolute price level (which is what broke the old model: trees can't
    predict prices outside the range they were trained on).
    """
    f = pd.DataFrame(index=close.index)
    logc = np.log(close)
    ret = logc.diff()

    for lag in RET_LAGS:
        f[f"ret_lag_{lag}"] = ret.shift(lag - 1)       # lag 1 = most recent return

    for w in MA_WINDOWS:
        f[f"close_vs_sma_{w}"] = close / close.rolling(w).mean() - 1
        f[f"vol_{w}"] = ret.rolling(w).std()

    ema12 = close.ewm(span=12, adjust=False).mean()
    ema26 = close.ewm(span=26, adjust=False).mean()
    f["macd_pct"] = (ema12 - ema26) / close
    f["momentum_10"] = close / close.shift(10) - 1
    f["rsi_14"] = _rsi(close, 14)

    vol_ma = volume.rolling(20).mean().replace(0, np.nan)
    f["volume_ratio"] = (volume / vol_ma).fillna(1.0)
    return f


def build_features(df):
    """
    X[t] uses data up to and including day t-1; y[t] = log(Close[t]/Close[t-1])
    (the next-day return). Also returns prev_close[t] so price levels can be rebuilt.
    """
    close = df["Close"].astype(float)
    volume = df["Volume"].astype(float)
    f = _scale_free_features(close, volume).shift(1)   # only info through t-1
    prev_close = close.shift(1)
    y = np.log(close / prev_close)

    feature_cols = list(f.columns)
    full = f.copy()
    full["_y"] = y
    full["_prev"] = prev_close
    full["_date"] = df["Date"]
    full["_close"] = close
    full = full.dropna().reset_index(drop=True)
    return (full[feature_cols].values, full["_y"].values, full["_date"].values,
            feature_cols, full["_prev"].values, full["_close"].values)


def next_day_feature_row(history_df, feature_cols):
    """Feature row for predicting the next unseen day, from everything known so far."""
    close = history_df["Close"].astype(float).reset_index(drop=True)
    volume = history_df["Volume"].astype(float).reset_index(drop=True)
    f = _scale_free_features(close, volume).iloc[[-1]]
    return f[feature_cols].values
