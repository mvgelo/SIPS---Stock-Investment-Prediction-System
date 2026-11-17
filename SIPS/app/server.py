"""HTTP layer. Thin on purpose: all stock/ML logic lives in model_adapter.py (and the model itself)."""
import functools
import threading
import time
from datetime import timedelta
from pathlib import Path

from flask import Flask, jsonify, request, send_file, send_from_directory, session

from . import appdb, config, fx, model_adapter as model, reports

STATIC = Path(__file__).resolve().parent / "static"


def create_app():
    app = Flask(__name__, static_folder=str(STATIC), static_url_path="/static")
    app.secret_key = config.secret_key()
    app.config.update(
        SESSION_COOKIE_HTTPONLY=True,
        SESSION_COOKIE_SAMESITE="Lax",
        PERMANENT_SESSION_LIFETIME=timedelta(minutes=config.SESSION_MINUTES),
        SESSION_REFRESH_EACH_REQUEST=True,          # inactivity timeout (FR-AUTH02)
        JSON_SORT_KEYS=False,
    )
    model.init()
    model.ensure_default_account()
    appdb.init()

    fails, fails_lock = {}, threading.Lock()         # tiny brute-force guard for /api/login

    # ------------------------------------------------------------------ helpers
    def err(message, status=400):
        return jsonify({"error": message}), status

    def login_required(fn):
        @functools.wraps(fn)
        def wrapper(*a, **kw):
            if "acc_id" not in session:
                return err("Please sign in.", 401)
            return fn(*a, **kw)
        return wrapper

    def stock_or_error(ticker):
        """Resolve a ticker and enforce SEC-02: users only see stocks on their own watchlist."""
        try:
            t = model.normalize(ticker)
        except ValueError as exc:
            return None, err(str(exc), 400)
        if t not in model.watchlist(session["acc_id"]):
            return None, err(f"{t} is not on your watchlist. Add it first.", 403)
        return t, None

    @app.before_request
    def csrf_guard():
        if request.path.startswith("/api/") and request.method not in ("GET", "HEAD", "OPTIONS"):
            if request.headers.get("X-Requested-With") != "fetch":
                return err("Missing request header.", 403)

    @app.after_request
    def headers(resp):
        resp.headers["X-Content-Type-Options"] = "nosniff"
        resp.headers["X-Frame-Options"] = "SAMEORIGIN"
        resp.headers["Referrer-Policy"] = "same-origin"
        if request.path.startswith("/api/"):
            resp.headers["Cache-Control"] = "no-store"
        return resp

    @app.errorhandler(Exception)
    def on_error(exc):
        if not request.path.startswith("/api/"):
            raise exc
        if isinstance(exc, model.AdapterError):
            return err(str(exc), 422)
        if isinstance(exc, ValueError):
            return err(str(exc), 400)
        app.logger.exception("Unhandled error")
        return err("Something went wrong on the server.", 500)

    # ------------------------------------------------------------------ pages
    @app.get("/")
    def index():
        resp = send_from_directory(STATIC, "index.html")
        resp.headers["Cache-Control"] = "no-cache"
        return resp

    # ------------------------------------------------------------------ auth
    @app.post("/api/login")
    def login():
        data = request.get_json(silent=True) or {}
        name, password = (data.get("username") or "").strip(), data.get("password") or ""
        if not name or not password:
            return err("Enter your username and password.", 400)
        key = (request.remote_addr, name.lower())
        with fails_lock:
            count, since = fails.get(key, (0, 0))
            if count >= config.LOGIN_MAX_FAILS and time.time() - since < config.LOGIN_LOCK_SECONDS:
                return err("Too many failed attempts. Try again in a minute.", 429)
        acc = model.login(name, password)
        if acc is None:
            with fails_lock:
                count, since = fails.get(key, (0, 0))
                fails[key] = (count + 1, time.time() if count + 1 >= config.LOGIN_MAX_FAILS else since)
            return err("Invalid username or password.", 401)
        with fails_lock:
            fails.pop(key, None)
        session.clear()
        session.update(acc_id=acc, name=name)
        session.permanent = True
        return jsonify({"user": {"id": acc, "name": name}})

    @app.post("/api/logout")
    def logout():
        session.clear()
        return jsonify({"ok": True})

    @app.get("/api/me")
    @login_required
    def me():
        return jsonify({"user": {"id": session["acc_id"], "name": session["name"]}, "session_minutes": config.SESSION_MINUTES})

    @app.post("/api/account/password")
    @login_required
    def change_password():
        data = request.get_json(silent=True) or {}
        model.change_password(session["acc_id"], data.get("current") or "", data.get("new") or "")
        return jsonify({"ok": True})

    @app.post("/api/account/username")
    @login_required
    def change_username():
        data = request.get_json(silent=True) or {}
        name = model.change_username(session["acc_id"], data.get("username") or "", data.get("password") or "")
        session["name"] = name
        return jsonify({"user": {"id": session["acc_id"], "name": name}})

    @app.get("/api/fx")
    @login_required
    def rate():
        return jsonify(fx.get_rate())

    # ------------------------------------------------------------------ watchlist
    @app.get("/api/suggest")
    @login_required
    def suggest():
        q = (request.args.get("q") or "").strip().upper()
        mine = set(model.watchlist(session["acc_id"]))
        out = []
        if q:
            for t, name in config.COMPANY_NAMES.items():
                if t.startswith(q) or q in name.upper():
                    out.append({"ticker": t, "name": name, "on_watchlist": t in mine})
            out.sort(key=lambda s: (not s["ticker"].startswith(q), s["ticker"]))
            try:                                              # any valid ticker can be typed in directly
                typed = model.normalize(q)
                if all(s["ticker"] != typed for s in out):
                    out.append({"ticker": typed, "name": "Look up this symbol", "on_watchlist": typed in mine})
            except ValueError:
                pass
        return jsonify({"items": out[:8]})

    def row(ticker):
        try:
            s = model.summary(ticker)
        except model.AdapterError as exc:
            s = {"ticker": ticker, "name": model.company_name(ticker), "error": str(exc)}
        s["timing"] = model.cached_timing(ticker)
        return s

    @app.get("/api/watchlist")
    @login_required
    def get_watchlist():
        items = [row(t) for t in model.watchlist(session["acc_id"])]
        as_of = max((i["date"] for i in items if "date" in i), default=None)
        return jsonify({"items": items, "data_as_of": as_of})

    @app.get("/api/watchlist/<ticker>")
    @login_required
    def get_watchlist_item(ticker):
        t, bad = stock_or_error(ticker)
        if bad:
            return bad
        return jsonify(row(t))

    @app.post("/api/watchlist")
    @login_required
    def add_watchlist():
        data = request.get_json(silent=True) or {}
        ticker, added = model.add_stock(session["acc_id"], data.get("ticker") or "")
        return jsonify({"added": added, "item": row(ticker)}), (201 if added else 200)

    @app.delete("/api/watchlist/<ticker>")
    @login_required
    def remove_watchlist(ticker):
        t = model.normalize(ticker)
        removed = model.remove_stock(session["acc_id"], t)
        if removed:
            model.forget(t)
        return jsonify({"removed": removed})

    # ------------------------------------------------------------------ stock data
    @app.get("/api/stocks/<ticker>/history")
    @login_required
    def stock_history(ticker):
        t, bad = stock_or_error(ticker)
        if bad:
            return bad
        rng = request.args.get("range", "1M")
        return jsonify({"ticker": t, "name": model.company_name(t), "range": rng.upper(),
                        "summary": model.summary(t), "rows": model.history(t, rng)})

    @app.get("/api/stocks/<ticker>/prediction")
    @login_required
    def stock_prediction(ticker):
        t, bad = stock_or_error(ticker)
        if bad:
            return bad
        amount = request.args.get("amount", config.DEFAULT_HORIZON[0])
        unit = request.args.get("unit", config.DEFAULT_HORIZON[1])
        return jsonify(model.predict(t, amount, unit, refresh=request.args.get("refresh") == "1"))

    # ------------------------------------------------------------------ reports
    def report_json(r):
        return {"id": r["id"], "ticker": r["ticker"], "type": r["type"], "horizon": r["horizon"],
                "title": r["title"], "created_at": r["created_at"], "size_bytes": r["size_bytes"]}

    @app.get("/api/reports")
    @login_required
    def list_reports():
        return jsonify({"items": [report_json(r) for r in appdb.list_reports(session["acc_id"])]})

    @app.post("/api/reports")
    @login_required
    def create_report():
        data = request.get_json(silent=True) or {}
        t, bad = stock_or_error(data.get("ticker") or "")
        if bad:
            return bad
        rep = reports.generate(session["acc_id"], t, data.get("type") or "prediction",
                               data.get("amount", config.DEFAULT_HORIZON[0]), data.get("unit", config.DEFAULT_HORIZON[1]),
                               data.get("include"))
        return jsonify(report_json(rep)), 201

    @app.get("/api/reports/<int:report_id>/pdf")
    @login_required
    def report_pdf(report_id):
        rep = appdb.get_report(session["acc_id"], report_id)
        if not rep or not reports.file_path(rep).exists():
            return err("Report not found.", 404)
        name = f"{rep['ticker']}-{rep['type']}-report-{time.strftime('%Y%m%d', time.localtime(rep['created_at']))}.pdf"
        return send_file(reports.file_path(rep), mimetype="application/pdf",
                         as_attachment=request.args.get("download") == "1", download_name=name)

    @app.delete("/api/reports/<int:report_id>")
    @login_required
    def delete_report(report_id):
        return jsonify({"removed": reports.remove(session["acc_id"], report_id)})

    return app
