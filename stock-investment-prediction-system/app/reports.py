"""Generates the exportable PDF analysis reports (SRS FR-RPT-01)."""
import io
import re
from datetime import datetime
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.dates as mdates          # noqa: E402
import matplotlib.pyplot as plt            # noqa: E402
import numpy as np                         # noqa: E402
import pandas as pd                        # noqa: E402
from reportlab.lib import colors           # noqa: E402
from reportlab.lib.pagesizes import A4     # noqa: E402
from reportlab.lib.styles import ParagraphStyle  # noqa: E402
from reportlab.lib.units import mm         # noqa: E402
from reportlab.lib.utils import ImageReader  # noqa: E402
from reportlab.pdfbase import pdfmetrics   # noqa: E402
from reportlab.pdfbase.ttfonts import TTFont  # noqa: E402
from reportlab.platypus import Image, KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle  # noqa: E402

from . import appdb, config, fx, model_adapter as model  # noqa: E402

# DejaVu ships with matplotlib and contains the peso sign, which the built-in PDF fonts lack.
_FONT_DIR = Path(matplotlib.get_data_path()) / "fonts" / "ttf"
pdfmetrics.registerFont(TTFont("DejaVu", str(_FONT_DIR / "DejaVuSans.ttf")))
pdfmetrics.registerFont(TTFont("DejaVu-Bold", str(_FONT_DIR / "DejaVuSans-Bold.ttf")))
pdfmetrics.registerFontFamily("DejaVu", normal="DejaVu", bold="DejaVu-Bold", italic="DejaVu", boldItalic="DejaVu-Bold")

DARK, VIOLET, GRID, SLATE, BLUE, AMBER = "#0F172A", "#7C3AED", "#E2E8F0", "#64748B", "#2563EB", "#F59E0B"
TIMING = {
    "favorable": ("FAVORABLE", "#DCFCE7", "#15803D"),
    "neutral": ("NEUTRAL", "#E2E8F0", "#334155"),
    "unfavorable": ("UNFAVORABLE", "#FEE2E2", "#B91C1C"),
}
TYPES = {"prediction": "Prediction", "trend": "Trend"}
CONTENT_W_MM = 174


# --------------------------------------------------------------------------- #
# formatting
# --------------------------------------------------------------------------- #
def title_case(text):
    """'forecast: current → next 1 week' -> 'Forecast: Current → Next 1 Week' (labels and headings, not sentences)."""
    return re.sub(r"(^|[\s(\-/])([a-z])", lambda m: m.group(1) + m.group(2).upper(), str(text))


def _usd(v):
    return f"${v:,.2f}"


def _php(v, rate):
    return f"₱{v * rate:,.2f}"


def _pct(v, digits=2):
    return f"{v:+.{digits}f}%".replace("-", "−")


def _d(s):
    return datetime.strptime(s, "%Y-%m-%d").strftime("%b %d, %Y")


# --------------------------------------------------------------------------- #
# charts
# --------------------------------------------------------------------------- #
def _style(ax):
    for side in ("top", "right"):
        ax.spines[side].set_visible(False)
    for side in ("left", "bottom"):
        ax.spines[side].set_color(GRID)
    ax.grid(color=GRID, lw=0.8)
    ax.set_axisbelow(True)
    ax.tick_params(colors=SLATE, labelsize=7.5, length=0)
    ax.xaxis.set_major_formatter(mdates.DateFormatter("%m-%d"))


def _png(fig):
    buf = io.BytesIO()
    fig.savefig(buf, format="png", dpi=170, bbox_inches="tight", facecolor="white")
    plt.close(fig)
    buf.seek(0)
    return buf


def _img(buf, width_mm=CONTENT_W_MM):
    iw, ih = ImageReader(buf).getSize()
    buf.seek(0)
    w = width_mm * mm
    return Image(buf, width=w, height=w * ih / iw)


def _daily_axis(ax, first, last, max_labels=45):
    """One tick per calendar day (no skipped days). Very long spans fall back to evenly spaced ticks."""
    span = (pd.Timestamp(last) - pd.Timestamp(first)).days
    if span <= max_labels:
        ax.xaxis.set_major_locator(mdates.DayLocator())
        ax.xaxis.set_major_formatter(mdates.DateFormatter("%m-%d"))
        ax.tick_params(axis="x", labelsize=6.2 if span > 14 else 7.5, labelrotation=60 if span > 9 else 0)
        ax.grid(axis="x", color="#F1F5F9", lw=0.7)
    else:
        ax.xaxis.set_major_locator(mdates.AutoDateLocator(minticks=6, maxticks=10))
        ax.xaxis.set_major_formatter(mdates.DateFormatter("%m-%d" if span < 400 else "%b %y"))


def chart_history(rows, sma=False):
    df = pd.DataFrame(rows)
    d = pd.to_datetime(df["date"])
    fig, ax = plt.subplots(figsize=(7.4, 2.5))
    ax.plot(d, df["close"], color=DARK, lw=1.6, label="Close")
    if sma:
        for w, c in ((20, BLUE), (50, AMBER)):
            if len(df) >= w:
                ax.plot(d, df["close"].rolling(w).mean(), color=c, lw=1.1, label=f"SMA {w}")
        ax.legend(frameon=False, fontsize=7.5, loc="upper left", ncol=3)
    _style(ax)
    if len(df) > 200:
        ax.xaxis.set_major_formatter(mdates.DateFormatter("%b %y"))
    return _png(fig)


def chart_forecast(pred):
    cur = pred["current"]
    xs = [pd.Timestamp(cur["date"])] + [pd.Timestamp(f["date"]) for f in pred["forecast"]]
    ys = [cur["price"]] + [f["predicted"] for f in pred["forecast"]]
    fig, ax = plt.subplots(figsize=(7.4, 2.6))
    ax.plot(xs, ys, color=VIOLET, ls="--", marker="o", ms=3.5, lw=1.8, label="Predicted")
    ax.scatter([xs[0]], [ys[0]], color=DARK, s=60, zorder=5, edgecolor="white", linewidth=1.5, label=f"Current {_usd(cur['price'])}")
    ax.legend(frameon=False, fontsize=7.5, loc="best")
    _style(ax)
    _daily_axis(ax, xs[0], xs[-1])
    return _png(fig)


def chart_backtest(pred):
    pm = pred["past_month"]
    d = [pd.Timestamp(r["date"]) for r in pm]
    fig, ax = plt.subplots(figsize=(7.4, 2.6))
    ax.plot(d, [r["actual"] for r in pm], color=DARK, lw=1.8, marker="o", ms=2.5, label="Actual")
    ax.plot(d, [r["predicted"] for r in pm], color=VIOLET, lw=1.6, ls="--", marker="o", ms=2.5, label="Model Prediction")
    rec = pred.get("track_record") or []
    if rec:
        ax.scatter([pd.Timestamp(r["date"]) for r in rec], [r["predicted"] for r in rec], marker="D", color=VIOLET,
                   edgecolor="white", s=26, zorder=5, label="Live Prediction (Made Day Before)")
    ax.legend(frameon=False, fontsize=7.5, loc="best")
    _style(ax)
    win = pred.get("month_window") or {"start": pm[0]["date"], "end": pm[-1]["date"]}
    start, end = pd.Timestamp(win["start"]), pd.Timestamp(win["end"])
    ax.set_xlim(start - pd.Timedelta(hours=12), end + pd.Timedelta(hours=12))      # the whole calendar month
    _daily_axis(ax, start, end)
    return _png(fig)


# --------------------------------------------------------------------------- #
# trend statistics (trend report)
# --------------------------------------------------------------------------- #
def trend_stats(df):
    last_date, last = df["Date"].iloc[-1], float(df["Close"].iloc[-1])
    changes = []
    for label, days in (("1 week", 7), ("1 month", 31), ("3 months", 92), ("6 months", 183), ("1 year", 366)):
        past = df[df["Date"] <= last_date - pd.Timedelta(days=days)]
        if len(past):
            changes.append((label, (last / float(past["Close"].iloc[-1]) - 1) * 100))
    year = df[df["Date"] >= last_date - pd.Timedelta(days=365)]
    ret = np.log(df["Close"].astype(float)).diff().dropna()
    return {
        "changes": changes,
        "high": float(year["Close"].max()), "low": float(year["Close"].min()),
        "vol": float(ret.tail(30).std() * np.sqrt(252) * 100) if len(ret) >= 30 else None,
        "sma20": float(df["Close"].tail(20).mean()), "sma50": float(df["Close"].tail(50).mean()),
        "last": last,
    }


# --------------------------------------------------------------------------- #
# PDF
# --------------------------------------------------------------------------- #
def _styles():
    base = dict(fontName="DejaVu", textColor=colors.HexColor(DARK))
    return {
        "h1": ParagraphStyle("h1", fontName="DejaVu-Bold", fontSize=19, leading=24, textColor=colors.HexColor(DARK)),
        "sub": ParagraphStyle("sub", fontSize=8.5, leading=12, textColor=colors.HexColor(SLATE), **{"fontName": "DejaVu"}),
        "h2": ParagraphStyle("h2", fontName="DejaVu-Bold", fontSize=11, leading=15, spaceBefore=10, spaceAfter=5, textColor=colors.HexColor(DARK)),
        "body": ParagraphStyle("body", fontSize=9, leading=13, **base),
        "label": ParagraphStyle("label", fontSize=7.5, leading=10, textColor=colors.HexColor(SLATE), fontName="DejaVu"),
        "value": ParagraphStyle("value", fontName="DejaVu-Bold", fontSize=12, leading=15, textColor=colors.HexColor(DARK)),
        "small": ParagraphStyle("small", fontSize=8, leading=11, textColor=colors.HexColor(SLATE), fontName="DejaVu"),
        "cell": ParagraphStyle("cell", fontSize=8.5, leading=11, **base),
        "cellb": ParagraphStyle("cellb", fontName="DejaVu-Bold", fontSize=8.5, leading=11, textColor=colors.HexColor(DARK)),
    }


NOTE_TEXT = "Skipped dates are weekends and market holidays, when the market is closed. Charts join those days with a straight line."


def _note(text=NOTE_TEXT):
    """Small blue info box explaining why dates skip ahead."""
    style = ParagraphStyle("note", fontName="DejaVu", fontSize=7.8, leading=10.5, textColor=colors.HexColor("#1E3A8A"))
    t = Table([[Paragraph(text, style)]], colWidths=[CONTENT_W_MM * mm])
    t.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#DBEAFE")),
                           ("LEFTPADDING", (0, 0), (-1, -1), 8), ("RIGHTPADDING", (0, 0), (-1, -1), 8),
                           ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 5)]))
    return t


def _table(data, widths, header=True, align_right_from=1):
    t = Table(data, colWidths=[w * mm for w in widths], repeatRows=1 if header else 0)
    style = [
        ("FONTNAME", (0, 0), (-1, -1), "DejaVu"), ("FONTSIZE", (0, 0), (-1, -1), 8.5),
        ("TEXTCOLOR", (0, 0), (-1, -1), colors.HexColor(DARK)),
        ("LINEBELOW", (0, 0), (-1, -1), 0.5, colors.HexColor(GRID)),
        ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
        ("ALIGN", (align_right_from, 0), (-1, -1), "RIGHT"), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
    ]
    if header:
        style += [("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#F8FAFC")), ("FONTNAME", (0, 0), (-1, 0), "DejaVu-Bold"),
                  ("TEXTCOLOR", (0, 0), (-1, 0), colors.HexColor(SLATE)), ("FONTSIZE", (0, 0), (-1, 0), 7.5)]
    t.setStyle(TableStyle(style))
    return t


def _build(path, c):
    S = _styles()
    rate, pred, rtype, inc = c["rate"]["rate"], c["pred"], c["type"], c["include"]
    cur, end = pred["current"], pred["end"]
    story = [
        Paragraph(c["title"], S["h1"]),
        Paragraph(f"{c['name']} · Generated {c['generated']} · Forecast Horizon: {title_case(pred['horizon_label'])}", S["sub"]),
        Spacer(1, 6 * mm),
    ]

    if inc["timing"]:
        word, bg, fg = TIMING.get(pred["timing"], TIMING["neutral"])
        move = f"Expected {_pct(pred['expected_move_pct'])} by {_d(end['date'])}" if end else "No forecast available"
        vals = (f"{_usd(cur['price'])} → {_usd(end['predicted'])}  ·  {_php(cur['price'], rate)} → {_php(end['predicted'], rate)}"
                if end else "")
        cell = [
            Paragraph(f'<font name="DejaVu" size="7.5" color="{fg}">INVESTMENT TIMING · {pred["horizon_label"].upper()}</font>', S["body"]),
            Paragraph(f'<font name="DejaVu-Bold" size="20" color="{fg}">{word}</font>', ParagraphStyle("v", leading=26)),
            Paragraph(f'<font color="{DARK}">{move}</font><br/><font name="DejaVu" size="8" color="{SLATE}">{vals}</font>', S["body"]),
        ]
        box = Table([[cell]], colWidths=[CONTENT_W_MM * mm])
        box.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, -1), colors.HexColor(bg)),
                                 ("LEFTPADDING", (0, 0), (-1, -1), 12), ("RIGHTPADDING", (0, 0), (-1, -1), 12),
                                 ("TOPPADDING", (0, 0), (-1, -1), 10), ("BOTTOMPADDING", (0, 0), (-1, -1), 10)]))
        story += [box, Spacer(1, 5 * mm)]

    def fig(label, value):
        return [Paragraph(title_case(label), S["label"]), Paragraph(value, S["value"])]
    figs = [
        fig("Current price", f"{_usd(cur['price'])}<br/><font name='DejaVu' size='8' color='{SLATE}'>{_php(cur['price'], rate)}</font>"),
        fig(f"Predicted ({_d(end['date']) if end else '—'})",
            f"{_usd(end['predicted'])}<br/><font name='DejaVu' size='8' color='{SLATE}'>{_php(end['predicted'], rate)}</font>" if end else "—"),
        fig("Expected change", _pct(pred["expected_move_pct"])),
        fig("Model updated", datetime.fromtimestamp(pred["updated_at"]).strftime("%b %d, %H:%M")),
    ]
    kt = Table([figs], colWidths=[CONTENT_W_MM / 4 * mm] * 4)
    kt.setStyle(TableStyle([("BOX", (0, 0), (-1, -1), 0.6, colors.HexColor(GRID)), ("INNERGRID", (0, 0), (-1, -1), 0.6, colors.HexColor(GRID)),
                            ("TOPPADDING", (0, 0), (-1, -1), 8), ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
                            ("LEFTPADDING", (0, 0), (-1, -1), 9), ("VALIGN", (0, 0), (-1, -1), "TOP")]))
    story += [kt, Spacer(1, 2 * mm)]

    if rtype == "trend":
        st = c["stats"]
        rows = [["Period", "Change"]] + [[title_case(lbl), _pct(v)] for lbl, v in st["changes"]]
        story += [Paragraph("Trend Statistics", S["h2"]), _table(rows, [100, 74])]
        extra = [["Measure", "Value"],
                 ["52-Week High", f"{_usd(st['high'])}  ·  {_php(st['high'], rate)}"],
                 ["52-Week Low", f"{_usd(st['low'])}  ·  {_php(st['low'], rate)}"],
                 ["30-Day Volatility (Annualised)", f"{st['vol']:.1f}%" if st["vol"] is not None else "—"],
                 ["Price Vs 20-Day Average", _pct((st["last"] / st["sma20"] - 1) * 100)],
                 ["Price Vs 50-Day Average", _pct((st["last"] / st["sma50"] - 1) * 100)]]
        story += [Spacer(1, 3 * mm), _table(extra, [100, 74])]
        if inc["history"]:
            story += [Paragraph("Price History With Moving Averages (1 Year)", S["h2"]), _img(chart_history(c["hist"], sma=True))]
        if inc["forecast"]:
            story += [Paragraph("Predicted Trajectory", S["h2"]), _img(chart_forecast(pred)), Spacer(1, 2 * mm), _note()]
    else:
        if inc["forecast"]:
            story += [Paragraph("Predicted Trajectory", S["h2"]), _img(chart_forecast(pred))]
            fr = [["Date", "Predicted (USD)", "Predicted (PHP)", "Vs Current"]]
            for f in pred["forecast"]:
                fr.append([_d(f["date"]), _usd(f["predicted"]), _php(f["predicted"], rate),
                           _pct((f["predicted"] - cur["price"]) / cur["price"] * 100)])
            story += [Spacer(1, 2 * mm), _table(fr, [50, 40, 46, 38]), Spacer(1, 2 * mm), _note()]
            m = pred["metrics"]
            story += [KeepTogether([
                Paragraph(f"Model Accuracy Over The Past Month ({_d(pred['month_window']['start'])} – {_d(pred['month_window']['end'])})", S["h2"]),
                _table([["Mean Abs. Error", "MAPE", "Naive MAPE", "Direction Hit-Rate"],
                        [_usd(m["mae"]), f"{m['mape']:.2f}%", f"{m['naive_mape']:.2f}%", f"{m['directional_accuracy']:.0f}%"]],
                       [43.5] * 4, align_right_from=0),
                Spacer(1, 3 * mm),
                _img(chart_backtest(pred)),
                Spacer(1, 2 * mm),
                _note(),
            ])]
        if inc["history"]:
            story += [Paragraph("Price History (1 Year)", S["h2"]), _img(chart_history(c["hist"]))]

    src = c["rate"]
    note = f"Peso values use USD/PHP {src['rate']:.2f} ({'live rate, ' + src['date'] if src.get('date') else 'fallback rate'})."
    story += [Spacer(1, 4 * mm), Paragraph(note, S["small"])]

    def footer(canvas, doc):
        canvas.saveState()
        canvas.setFont("DejaVu", 7)
        canvas.setFillColor(colors.HexColor(SLATE))
        canvas.drawString(18 * mm, 10 * mm, f"SIPS · {c['title']}")
        canvas.drawCentredString(A4[0] / 2, 10 * mm, "Statistical estimate only — not financial advice.")
        canvas.drawRightString(A4[0] - 18 * mm, 10 * mm, f"Page {doc.page}")
        canvas.restoreState()

    doc = SimpleDocTemplate(str(path), pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm, topMargin=16 * mm,
                            bottomMargin=18 * mm, title=c["title"], author="SIPS")
    doc.build(story, onFirstPage=footer, onLaterPages=footer)


# --------------------------------------------------------------------------- #
# public API
# --------------------------------------------------------------------------- #
def generate(acc_id, ticker, rtype, amount=1, unit="weeks", include=None):
    rtype = str(rtype).lower()
    if rtype not in TYPES:
        raise ValueError("Report type must be 'prediction' or 'trend'.")
    inc = {"history": True, "forecast": True, "timing": True}
    inc.update({k: bool(v) for k, v in (include or {}).items() if k in inc})

    pred = model.predict(ticker, amount, unit)            # cached; trains if needed
    ctx = {
        "title": f"{ticker} — {TYPES[rtype]} Report", "name": model.company_name(ticker), "type": rtype,
        "include": inc, "pred": pred, "rate": fx.get_rate(),
        "generated": datetime.now().strftime("%b %d, %Y %H:%M"),
        "hist": model.history(ticker, "1Y"),
    }
    if rtype == "trend":
        ctx["stats"] = trend_stats(model.raw_prices(ticker))

    rid = appdb.add_report(acc_id, ticker, rtype, pred["horizon_label"].replace("next ", ""), ctx["title"], "", 0)
    rel = f"{acc_id}/{rid}.pdf"
    path = config.REPORTS_DIR / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        _build(path, ctx)
    except Exception:
        appdb.delete_report(acc_id, rid)
        path.unlink(missing_ok=True)
        raise
    appdb.set_filename(rid, rel, path.stat().st_size)
    return appdb.get_report(acc_id, rid)


def file_path(report):
    return config.REPORTS_DIR / report["filename"]


def remove(acc_id, report_id):
    rep = appdb.get_report(acc_id, report_id)
    if not rep:
        return False
    file_path(rep).unlink(missing_ok=True)
    return appdb.delete_report(acc_id, report_id)
