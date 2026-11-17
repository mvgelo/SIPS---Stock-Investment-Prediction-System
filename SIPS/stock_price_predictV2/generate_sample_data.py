import sys
import numpy as np
import pandas as pd


def generate(num_days=1500, start_price=100.0, ticker="DEMO", seed=42):
    rng = np.random.default_rng(seed)

    # Simulate daily log-returns with a small positive drift and
    # volatility clustering (GARCH-ish) so the series looks like a real stock.
    mu = 0.0004
    vol = np.zeros(num_days)
    vol[0] = 0.015
    returns = np.zeros(num_days)
    for t in range(1, num_days):
        vol[t] = 0.90 * vol[t - 1] + 0.10 * abs(returns[t - 1]) + 0.0015
        returns[t] = rng.normal(mu, vol[t])

    close = start_price * np.exp(np.cumsum(returns))

    # Derive plausible open/high/low/volume from close.
    open_ = close * (1 + rng.normal(0, 0.003, num_days))
    high = np.maximum(open_, close) * (1 + np.abs(rng.normal(0, 0.004, num_days)))
    low = np.minimum(open_, close) * (1 - np.abs(rng.normal(0, 0.004, num_days)))
    volume = rng.integers(1_000_000, 8_000_000, num_days)

    dates = pd.bdate_range(end=pd.Timestamp.today().normalize(), periods=num_days)

    df = pd.DataFrame(
        {
            "Date": dates,
            "Open": open_.round(2),
            "High": high.round(2),
            "Low": low.round(2),
            "Close": close.round(2),
            "Volume": volume,
        }
    )
    df.insert(1, "Ticker", ticker)
    return df


if __name__ == "__main__":
    out_path = sys.argv[1] if len(sys.argv) > 1 else "data/sample_stock.csv"
    num_days = int(sys.argv[2]) if len(sys.argv) > 2 else 1500
    start_price = float(sys.argv[3]) if len(sys.argv) > 3 else 100.0
    ticker = sys.argv[4] if len(sys.argv) > 4 else "DEMO"

    df = generate(num_days=num_days, start_price=start_price, ticker=ticker)
    df.to_csv(out_path, index=False)
    print(f"Wrote {len(df)} rows of synthetic daily data for '{ticker}' to {out_path}")
    print(df.tail())
