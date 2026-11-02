"""The app's own tiny SQLite file. Only holds the index of generated reports."""
import sqlite3
import time
from contextlib import contextmanager

from . import config


@contextmanager
def connect():
    conn = sqlite3.connect(config.APP_DB)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init():
    with connect() as conn:
        conn.execute(
            """CREATE TABLE IF NOT EXISTS reports (
                   id INTEGER PRIMARY KEY AUTOINCREMENT,
                   acc_id INTEGER NOT NULL,
                   ticker TEXT NOT NULL,
                   type TEXT NOT NULL,
                   horizon TEXT NOT NULL,
                   title TEXT NOT NULL,
                   created_at INTEGER NOT NULL,
                   filename TEXT NOT NULL,
                   size_bytes INTEGER NOT NULL DEFAULT 0
               )"""
        )


def add_report(acc_id, ticker, rtype, horizon, title, filename, size):
    with connect() as conn:
        cur = conn.execute(
            "INSERT INTO reports (acc_id, ticker, type, horizon, title, created_at, filename, size_bytes) "
            "VALUES (?,?,?,?,?,?,?,?)",
            (acc_id, ticker, rtype, horizon, title, int(time.time()), filename, size),
        )
        return cur.lastrowid


def list_reports(acc_id):
    with connect() as conn:
        rows = conn.execute("SELECT * FROM reports WHERE acc_id = ? ORDER BY created_at DESC, id DESC", (acc_id,)).fetchall()
    return [dict(r) for r in rows]


def get_report(acc_id, report_id):
    with connect() as conn:
        row = conn.execute("SELECT * FROM reports WHERE id = ? AND acc_id = ?", (report_id, acc_id)).fetchone()
    return dict(row) if row else None


def set_filename(report_id, filename, size):
    with connect() as conn:
        conn.execute("UPDATE reports SET filename = ?, size_bytes = ? WHERE id = ?", (filename, size, report_id))


def delete_report(acc_id, report_id):
    with connect() as conn:
        cur = conn.execute("DELETE FROM reports WHERE id = ? AND acc_id = ?", (report_id, acc_id))
        return cur.rowcount > 0
