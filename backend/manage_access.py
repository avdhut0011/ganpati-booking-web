"""Local-only upgrade and account recovery. Run from the backend directory."""
import argparse
from getpass import getpass

from fastapi import HTTPException

from app.database import SessionLocal, engine
from app.models.admin import AdminUser
from app.models.booking import Booking
from app.models.stall import Stall
from app.services.admin_service import get_password_hash


def upgrade_schema():
    from app.upgrade import upgrade
    print("Schema revision", upgrade(engine))


def assign(db, stall_id, usernames, booking_ids, single_stall):
    if not db.get(Stall, stall_id):
        raise SystemExit("Unknown stall")
    if single_stall and db.query(Stall).count() != 1:
        raise SystemExit("Multiple stalls present. Assign each record explicitly.")
    for model, key, ids in [(AdminUser, AdminUser.username, usernames),
                             (Booking, Booking.booking_id, booking_ids)]:
        query = db.query(model).filter(model.stall_id.is_(None))
        if not single_stall:
            query = query.filter(key.in_(ids))
            if query.count() != len(set(ids)):
                raise SystemExit("Unknown or already assigned record. No changes saved.")
        query.update({model.stall_id: stall_id}, synchronize_session=False)
    db.commit()


def reset_password(db, username):
    user = db.query(AdminUser).filter_by(username=username).one_or_none()
    if not user:
        raise SystemExit("Unknown username")
    password = getpass("New password (10+ characters): ")
    if password != getpass("Confirm password: "):
        raise SystemExit("Passwords differ")
    try:
        user.hashed_password = get_password_hash(password)
    except HTTPException as exc:
        raise SystemExit(exc.detail)
    db.commit()
    print("Password changed. Account activation and role unchanged.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("upgrade-schema")
    commands.add_parser("schema-status")
    commands.add_parser("status")
    commands.add_parser("import-balances")
    commands.add_parser("reset-password").add_argument("username")
    mapping = commands.add_parser("assign")
    mapping.add_argument("stall_id", type=int)
    mapping.add_argument("--user", action="append", default=[])
    mapping.add_argument("--booking", action="append", default=[])
    mapping.add_argument("--single-stall", action="store_true")
    args = parser.parse_args()
    if args.command == "schema-status":
        from app.upgrade import version, MIGRATIONS
        with engine.connect() as conn:
            current = version(conn)
            print(f"Schema revision {current}/{len(MIGRATIONS)}")
            if current != len(MIGRATIONS):
                raise SystemExit(1)
        return
    if args.command == "upgrade-schema":
        upgrade_schema()
        return
    with SessionLocal() as db:
        if args.command == "import-balances":
            from app.services.ledger import materialize
            count = 0
            for booking in db.query(Booking).filter(Booking.stall_id.isnot(None)):
                if booking.advance_amount and not booking.transactions:
                    materialize(db, booking)
                    count += 1
            db.commit()
            print("Imported opening balances:", count)
        elif args.command == "reset-password":
            reset_password(db, args.username)
        elif args.command == "assign":
            assign(db, args.stall_id, args.user, args.booking, args.single_stall)
        else:
            for stall in db.query(Stall):
                print("Stall", stall.id, stall.stall_code, "active", stall.is_active)
            for user in db.query(AdminUser):
                print(user.username, user.role, "stall", user.stall_id, "active", user.is_active)
            for row in db.query(Booking.booking_id).filter(Booking.stall_id.is_(None)):
                print("Unassigned booking", row.booking_id)


if __name__ == "__main__":
    main()
