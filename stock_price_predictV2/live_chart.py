import threading
import time

import matplotlib
import matplotlib.dates as mdates
import matplotlib.pyplot as plt
import pandas as pd

import database
from display import view_window
from stock_api import live_update

_NON_INTERACTIVE = {"agg", "pdf", "svg", "ps", "cairo", "template"}


def run_live_chart(stock_name, horizon="week", run_at=None, period_sec=86400,
                   max_updates=None, save_path=None, keep_open=True):
    ticker = database.normalize_ticker(stock_name)
    interactive = matplotlib.get_backend().lower() not in _NON_INTERACTIVE
    save_path = save_path or (None if interactive else f"live_chart_{ticker}.png")

    fig, (ax_top, ax_rec) = plt.subplots(2, 1, figsize=(11, 8), gridspec_kw={"height_ratios": [3, 2]})
    stop = threading.Event()
    if interactive:
        plt.ion()
        plt.show(block=False)

    def redraw(result):
        cur_date = pd.Timestamp(result["live_price_date"])
        cur_price = result["live_price"]
        days, label = view_window(result)
        fc = result["forecast"]
        if days is not None:
            limit = cur_date + pd.Timedelta(days=days)
            fc = [f for f in fc if pd.Timestamp(f["date"]) <= limit]

        # ---- top: current -> next week / month ----
        ax_top.clear()
        ax_top.plot([cur_date] + [pd.Timestamp(f["date"]) for f in fc],
                    [cur_price] + [f["predicted"] for f in fc],
                    color="#dc2626", ls="--", marker="o", ms=4, label=f"Predicted (to {label})")
        ax_top.scatter([cur_date], [cur_price], color="#16a34a", s=90, zorder=5,
                       label=f"Current {cur_price:.2f}")
        ax_top.set_title(f"{ticker}  |  current -> {label}  |  timing: {result['timing'].upper()}")
        ax_top.set_ylabel("Price")
        ax_top.legend(loc="best", fontsize=8)
        ax_top.grid(alpha=0.3)
        ax_top.xaxis.set_major_formatter(mdates.DateFormatter("%m-%d"))

        # ---- bottom: predicted vs actual over the past month ----
        ax_rec.clear()
        pm = result["past_month"]
        d = [pd.Timestamp(r["date"]) for r in pm]
        ax_rec.plot(d, [r["actual"] for r in pm], color="#16a34a", marker="o", ms=3, label="Actual")
        ax_rec.plot(d, [r["predicted"] for r in pm], color="#f59e0b", marker="x", ls="--",
                    label="Model prediction (trained without these days)")
        rec = result.get("track_record") or []
        if rec:                                   # live forecasts saved on earlier days
            ax_rec.scatter([pd.Timestamp(r["date"]) for r in rec], [r["predicted"] for r in rec],
                           marker="D", color="#7c3aed", zorder=5, label="Live prediction (made day before)")
        ax_rec.legend(loc="best", fontsize=8)
        ax_rec.xaxis.set_major_formatter(mdates.DateFormatter("%m-%d"))
        ax_rec.set_title(f"Predicted vs actual, past month  (updated {time.strftime('%Y-%m-%d %H:%M')})")
        ax_rec.set_ylabel("Price")
        ax_rec.grid(alpha=0.3)

        fig.tight_layout()
        if save_path:
            fig.savefig(save_path, dpi=120)
        if interactive:
            fig.canvas.draw_idle()
            plt.pause(0.05)

    def wait(seconds):
        if not interactive:
            stop.wait(seconds)                       # also wakes up the moment stop is set
            return
        end = time.time() + seconds                  # keep the window alive in 1 s slices
        while time.time() < end and not stop.is_set():
            plt.pause(min(1.0, max(0.0, end - time.time())))
            if not plt.fignum_exists(fig.number):    # window closed -> stop the loop
                stop.set()

    result = live_update(ticker, live=True, horizon=horizon, run_at=run_at, period_sec=period_sec,
                         on_update=redraw, max_updates=max_updates, stop_event=stop, sleep_fn=wait)
    if interactive and keep_open and plt.fignum_exists(fig.number):
        plt.ioff()
        plt.show()                                # blocks until the window is closed
    return result


def plot_past_record_prediction(result, save_path=None):
    r = result
    end, target = pd.Timestamp(r["end_date"]), pd.Timestamp(r["target_date"])
    span = max(target - end, pd.Timedelta(days=90))
    df = database.get_prices(r["stock"], end - span, target + max(pd.Timedelta(days=7), span * 0.1))
    train, after = df[df["Date"] <= end], df[df["Date"] > end]

    fig, ax = plt.subplots(figsize=(11, 5.5))
    ax.plot(train["Date"], train["Close"], color="#2563eb", label="Training data (seen by the model)")
    if len(after):
        ax.plot(after["Date"], after["Close"], color="#16a34a", alpha=0.8,
                label="Actual after end_date (not seen)")
    ax.axvline(end, color="gray", ls=":", label=f"end_date {r['end_date']}")
    ax.plot([pd.Timestamp(r["last_known_date"]), target], [r["last_known_close"], r["predicted_close"]],
            color="#dc2626", ls="--")
    ax.scatter([target], [r["predicted_close"]], color="#dc2626", marker="*", s=220, zorder=5,
               label=f"Predicted {r['predicted_close']:.2f} on {r['target_date']}")
    if r["actual"] is not None:
        ax.scatter([target], [r["actual"]], color="#16a34a", s=90, zorder=5,
                   label=f"Actual {r['actual']:.2f} (error {r['error_pct']:+.1f}%)")
    unit = r["sorted_by"][:-1]
    ax.set_title(f"{r['stock']}  |  trained {r['start_date']} -> {r['end_date']}  |  "
                 f"prediction 1 {unit} after end_date")
    ax.set_ylabel("Price")
    ax.legend(loc="best", fontsize=8)
    ax.grid(alpha=0.3)
    fig.autofmt_xdate()
    fig.tight_layout()

    interactive = matplotlib.get_backend().lower() not in _NON_INTERACTIVE
    save_path = save_path or (None if interactive else f"past_prediction_{r['stock']}_{r['sorted_by']}.png")
    if save_path:
        fig.savefig(save_path, dpi=120)
    return fig