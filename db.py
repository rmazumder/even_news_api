import sqlite3
from pathlib import Path

DB_PATH = Path(__file__).parent / "news.db"

SCHEMA = """
CREATE TABLE IF NOT EXISTS news (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category TEXT NOT NULL,
    heading TEXT NOT NULL,
    description TEXT NOT NULL,
    details TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_news_category ON news(category);
"""


def connect():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    with connect() as conn:
        conn.executescript(SCHEMA)
        count = conn.execute("SELECT COUNT(*) FROM news").fetchone()[0]
        if count == 0:
            from data import NEWS
            conn.executemany(
                "INSERT INTO news (category, heading, description, details) VALUES (?, ?, ?, ?)",
                [(n["category"], n["heading"], n["description"], n["details"]) for n in NEWS],
            )


def all_categories():
    with connect() as conn:
        rows = conn.execute("SELECT DISTINCT category FROM news ORDER BY category").fetchall()
        return [r["category"] for r in rows]


def news_by_category(category):
    with connect() as conn:
        rows = conn.execute(
            "SELECT * FROM news WHERE category = ? ORDER BY id", (category.lower(),)
        ).fetchall()
        return [dict(r) for r in rows]


def all_news():
    with connect() as conn:
        rows = conn.execute("SELECT * FROM news ORDER BY id").fetchall()
        return [dict(r) for r in rows]


def get_news(news_id):
    with connect() as conn:
        row = conn.execute("SELECT * FROM news WHERE id = ?", (news_id,)).fetchone()
        return dict(row) if row else None


def insert_news(category, heading, description, details):
    with connect() as conn:
        cur = conn.execute(
            "INSERT INTO news (category, heading, description, details) VALUES (?, ?, ?, ?)",
            (category.lower(), heading, description, details),
        )
        new_id = cur.lastrowid
    return get_news(new_id)


def update_news(news_id, fields):
    allowed = {"category", "heading", "description", "details"}
    sets = {k: v for k, v in fields.items() if k in allowed}
    if not sets:
        return get_news(news_id)
    if "category" in sets:
        sets["category"] = sets["category"].lower()
    clause = ", ".join(f"{k} = ?" for k in sets)
    with connect() as conn:
        conn.execute(f"UPDATE news SET {clause} WHERE id = ?", (*sets.values(), news_id))
    return get_news(news_id)


def delete_news(news_id):
    with connect() as conn:
        cur = conn.execute("DELETE FROM news WHERE id = ?", (news_id,))
        return cur.rowcount > 0
