"""Idempotent additive upgrade for installations predating seasonal inventory."""
from datetime import datetime, timezone, timedelta
from sqlalchemy import inspect, text
from app.database import Base
from app.models import admin, booking, operations, stall


def baseline(conn):
    current = datetime.now(timezone(timedelta(hours=5, minutes=30))).year
    Base.metadata.create_all(conn)
    fields = {
        "stalls": {"active_year": "INTEGER"},
        "bookings": {"stall_id": "INTEGER REFERENCES stalls(id)", "season": "INTEGER",
                     "fulfillment": "VARCHAR DEFAULT 'PENDING' NOT NULL",
                     "handover_method": "VARCHAR DEFAULT 'PICKUP' NOT NULL",
                     "scheduled_at": "TIMESTAMP", "handover_note": "VARCHAR DEFAULT ''",
                     "recipient": "VARCHAR DEFAULT ''", "completed_at": "TIMESTAMP",
                     "completed_by": "VARCHAR"},
        "admin_users": {"stall_id": "INTEGER REFERENCES stalls(id)"},
    }
    for table, columns in fields.items():
        existing = {c["name"] for c in inspect(conn).get_columns(table)}
        for name, definition in columns.items():
            if name not in existing:
                conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {name} {definition}"))
    conn.execute(text("UPDATE stalls SET active_year=:year WHERE active_year IS NULL"), {"year": current})
    conn.execute(text("UPDATE bookings SET fulfillment='CANCELLED' WHERE booking_status='CANCELLED' AND fulfillment='PENDING'"))
    rows = conn.execute(text("SELECT id, booking_id, booking_date, created_timestamp FROM bookings WHERE season IS NULL")).all()
    for row in rows:
        year = None
        for fmt in ("%d/%m/%Y", "%Y-%m-%d"):
            try:
                year = datetime.strptime(row.booking_date or "", fmt).year
                break
            except ValueError:
                pass
        if not year:
            parts = (row.booking_id or "").split("-")
            if len(parts) == 3 and parts[1].isdigit() and len(parts[1]) == 4:
                year = int(parts[1])
            elif str(row.created_timestamp)[:4].isdigit():
                year = int(str(row.created_timestamp)[:4])
        conn.execute(text("UPDATE bookings SET season=:year WHERE id=:id"),
                     {"year": year or current, "id": row.id})
    conn.execute(text("CREATE INDEX IF NOT EXISTS ix_booking_season_stall ON bookings (stall_id, season)"))

def protect_reservations(conn):
    fields = {c["name"] for c in inspect(conn).get_columns("bookings")}
    if "statue_key" not in fields:
        conn.execute(text("ALTER TABLE bookings ADD COLUMN statue_key VARCHAR"))
    rows = conn.execute(text("SELECT id, statue_number FROM bookings WHERE statue_key IS NULL")).all()
    if rows:
        changes = []
        for row in rows:
            normalized = booking.statue_key(row.statue_number or "")
            if not normalized:
                raise RuntimeError(f"Missing statue number on booking row {row.id}")
            changes.append({"id": row.id, "key": normalized})
        conn.execute(text("UPDATE bookings SET statue_key=:key WHERE id=:id"), changes)
    conflict = conn.execute(text("""
        SELECT stall_id, season, min(id), max(id) FROM bookings
        WHERE stall_id IS NOT NULL AND booking_status IN ('BOOKED','PAID')
        GROUP BY stall_id, season, statue_key HAVING COUNT(*) > 1
    """)).first()
    if conflict:
        raise RuntimeError(f"Duplicate active statues in stall {conflict[0]}, season {conflict[1]}, "
                           f"booking rows {conflict[2]} and {conflict[3]}. Review before upgrading.")
    conn.execute(text("""CREATE UNIQUE INDEX IF NOT EXISTS uq_reserved_statue
                         ON bookings (stall_id, season, statue_key)
                         WHERE booking_status IN ('BOOKED','PAID')"""))
    conn.execute(text("""CREATE INDEX IF NOT EXISTS ix_events_by_season
                         ON booking_events (stall_id, season, id)"""))


def daily_closings(conn):
    operations.Closing.__table__.create(conn, checkfirst=True)


def management(conn):
    operations.Review.__table__.create(conn, checkfirst=True)
    operations.AdminEvent.__table__.create(conn, checkfirst=True)


def cash_counts(conn):
    operations.CashCount.__table__.create(conn, checkfirst=True)


MIGRATIONS = (baseline, protect_reservations, daily_closings, management, cash_counts)


def version(conn):
    if not inspect(conn).has_table("schema_revisions"):
        return 0
    rows = conn.execute(text("SELECT revision, name FROM schema_revisions ORDER BY revision")).all()
    expected = [(i, fn.__name__) for i, fn in enumerate(MIGRATIONS, 1)]
    if [tuple(row) for row in rows] != expected[:len(rows)]:
        raise RuntimeError("Unknown or incomplete database migration history")
    return len(rows)


def upgrade(engine):
    with engine.begin() as conn:
        if engine.dialect.name == "sqlite":
            conn.exec_driver_sql("BEGIN IMMEDIATE")
        else:
            conn.execute(text("SELECT pg_advisory_xact_lock(7149021)"))
        conn.execute(text("""CREATE TABLE IF NOT EXISTS schema_revisions (
            revision INTEGER PRIMARY KEY, name VARCHAR NOT NULL,
            applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)"""))
        current = version(conn)
        for revision, fn in enumerate(MIGRATIONS, 1):
            if revision > current:
                fn(conn)
                conn.execute(text("INSERT INTO schema_revisions (revision,name) VALUES (:rev,:name)"),
                             {"rev": revision, "name": fn.__name__})
        return len(MIGRATIONS)
