import time
from datetime import date, timedelta


def _clock(unix_seconds):
    return time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(unix_seconds))


_SPAN = {"week": (7, "next week"), "month": (31, "next month")}


def view_window(result):
    """(calendar days to show after the current date or None for all, label) from result['horizon']."""
    h = str(result.get("horizon", "week")).lower()
    if h in _SPAN:
        return _SPAN[h]
    return None, f"next {result.get('horizon_days', '?')} trading days"


def format_prediction(result, max_days="auto"):
    """
    Current price -> forecast up to next week (horizon "week") or next month (horizon "month").
    max_days: "auto" follows result['horizon']; an int overrides; None shows everything.
    """
    r = result
    auto_days, label = view_window(r)
    if max_days == "auto":
        max_days = auto_days
    current_price = r.get("live_price", r["last_close"])
    current_date = r.get("live_price_date", r["last_date"])

    forecast = r["forecast"]
    if max_days is not None:
        limit = str(date.fromisoformat(current_date) + timedelta(days=max_days))
        forecast = [f for f in forecast if f["date"] <= limit]

    lines = ["=" * 64,
             f" {r['stock']}  |  current -> {label}",
             f" Updated: {_clock(r.get('updated_at', r['generated_at']))}",
             "=" * 64,
             f"\nCURRENT  {current_date}   {current_price:.2f}"]

    chk = r.get("prediction_check")
    if chk:
        lines.append(f"  (yesterday's prediction for today: {chk['predicted']:.2f} | "
                     f"actual {chk['actual']:.2f} | error {chk['error_pct']:+.2f}%)")

    lines.append("\nFORECAST")
    lines.append(f"  {'unix seconds':>12}  {'date':<10}  {'predicted':>9}  {'vs current':>10}")
    for f in forecast:
        vs = (f["predicted"] - current_price) / current_price * 100
        lines.append(f"  {f['timestamp']:>12}  {f['date']:<10}  {f['predicted']:>9.2f}  {vs:>+9.2f}%")

    if forecast:
        end_move = (forecast[-1]["predicted"] - current_price) / current_price * 100
        lines.append(f"\nExpected move to {forecast[-1]['date']}: {end_move:+.2f}%  ->  "
                     f"timing: {r['timing'].upper()}")
    m = r["metrics"]
    lines.append(f"Model accuracy over the past month: MAPE {m['mape']:.2f}% "
                 f"(naive 'tomorrow = today': {m['naive_mape']:.2f}%), "
                 f"direction hit-rate {m['directional_accuracy']:.0f}%")
    lines.append("Statistical estimate only - not financial advice.")
    return "\n".join(lines)


def display_prediction(result, max_days="auto"):
    """Print the current -> next week/month result and return the printed text."""
    text = format_prediction(result, max_days)
    print(text)
    return text


def format_past_record_prediction(result):
    r = result
    lines = ["=" * 64,
             f" {r['stock']}  |  prediction from past records (no updates)",
             "=" * 64,
             f" Trained on {r['trained_on_rows']} daily rows: {r['start_date']} -> {r['end_date']}",
             f" Last known close: {r['last_known_close']:.2f}  ({r['last_known_date']})",
             "",
             f" Prediction for 1 {r['sorted_by'][:-1]} after end_date -> {r['target_date']} "
             f"(unix {r['target_timestamp']}, {r['steps_ahead']} trading days ahead)",
             f"   Predicted close : {r['predicted_close']:.2f}  ({r['expected_move_pct']:+.2f}% vs last known)"]
    if r["actual"] is not None:
        lines.append(f"   Actual close    : {r['actual']:.2f}  (error {r['error_pct']:+.2f}%)")
    else:
        lines.append("   Actual close    : not in the stored data")
    if r["steps_ahead"] > 21:
        lines.append("\n Note: this is a long multi-step forecast; each step builds on the previous"
                     "\n prediction, so treat it as a rough trend, not a precise price.")
    lines.append("Statistical estimate only - not financial advice.")
    return "\n".join(lines)


def display_past_record_prediction(result):
    text = format_past_record_prediction(result)
    print(text)
    return text
