"""The SQLite-to-Postgres rewrite used when DATABASE_URL is set.

The whole suite also runs against a real Postgres when CCA_TEST_DATABASE_URL is set (CI does this).
"""

from app import db


def test_placeholders_are_rewritten():
    assert db._pg_sql("SELECT * FROM users WHERE id = ?") == "SELECT * FROM users WHERE id = %s"
    assert db._pg_sql("UPDATE users SET name = :name WHERE id = :id") == (
        "UPDATE users SET name = %(name)s WHERE id = %(id)s"
    )


def test_sqlite_only_syntax_is_translated():
    assert "IS DISTINCT FROM %s" in db._pg_sql("UPDATE s SET x = 1 WHERE id IS NOT ?")
    assert "ILIKE" in db._pg_sql("SELECT 1 FROM a WHERE name LIKE ?")
    assert db._pg_sql("SELECT '100%'") == "SELECT '100%%'"


def test_schema_types_use_serial_ids_and_double_precision_money():
    ddl = db._pg_types("id INTEGER PRIMARY KEY AUTOINCREMENT, amount REAL NOT NULL")
    assert "SERIAL PRIMARY KEY" in ddl
    assert "DOUBLE PRECISION" in ddl
    assert "REAL" not in ddl.replace("DOUBLE PRECISION", "")


def test_rows_answer_by_name_and_position():
    row = db._PgRow({"id": 7, "email": "a@b.c"})
    assert row["email"] == "a@b.c"
    assert row[0] == 7
    assert dict(row) == {"id": 7, "email": "a@b.c"}


def test_sqlite_is_the_default(monkeypatch):
    from app.config import reset_settings

    monkeypatch.delenv("DATABASE_URL", raising=False)
    reset_settings()
    try:
        assert db.using_postgres() is False
    finally:
        reset_settings()
