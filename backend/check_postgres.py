"""Create and dispose an isolated PostgreSQL cluster. Never use the configured server."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
import os
from pathlib import Path
import secrets
import socket
import subprocess
import tempfile
from unittest.mock import patch

from fastapi.testclient import TestClient


def run(*command):
    subprocess.run(command, check=True, timeout=120,
                   creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))


def exercise(root):
    from app.main import app
    from app.database import engine
    from app.services import backup, booking_service
    from app.upgrade import upgrade, MIGRATIONS
    import psycopg2
    if upgrade(engine) != len(MIGRATIONS):
        raise RuntimeError("Upgrade did not reach latest revision")
    with TestClient(app) as client, patch.object(booking_service, "generate_marathi_pdf", return_value={}):
        setup = client.post("/api/setup/init", headers={"X-Setup-Key": os.environ["SETUP_KEY"]},
                            json={"stall": {"stallName": "Postgres test"},
                                  "owner": {"username": "first", "password": secrets.token_hex(20)}})
        setup.raise_for_status()
        headers = {"Authorization": "Bearer " + setup.json()["access_token"]}
        manager_password = secrets.token_hex(20)
        other = client.post("/api/stalls/", headers=headers, json={
            "stallName": "Second stall", "admin": {"username": "manager", "password": manager_password}})
        other.raise_for_status()
        manager = client.post("/api/admin/login", data={"username": "manager", "password": manager_password})
        manager.raise_for_status()
        local = {"Authorization": "Bearer " + manager.json()["access_token"]}
        member = client.post("/api/admin/owners", headers=local,
                             json={"username": "team", "password": secrets.token_hex(20)})
        member.raise_for_status()
        assert member.json()["stallId"] == other.json()["stall"]["id"]
        assert client.get("/api/admin/owners", headers=headers).json() == []
        assert client.get("/api/admin/owners", headers={**local, "X-Stall-Id": "1"}).status_code == 403
        data = {"customerName": "Sample", "mobileNumber": "0000000000", "statueNumber": "A1",
                "totalAmount": 200, "advanceAmount": 50}
        def reserve(i):
            result = client.post("/api/bookings/", headers=headers, json=data)
            result.raise_for_status()
            return result.json()["bookingId"]
        with ThreadPoolExecutor(max_workers=4) as pool:
            codes = [code for code in pool.map(reserve, range(4)) if code]
        assert len(codes) == 1, codes
        def pay(i):
            return client.patch(f"/api/bookings/{codes[0]}/pay", headers=headers,
                                json={"expectedNet": 50, "paidAmount": 75, "finalPaymentMode":"UPI"}).status_code
        with ThreadPoolExecutor(max_workers=3) as pool:
            results = sorted(pool.map(pay, range(3)))
        assert results == [200, 409, 409], results
        assert client.get("/api/admin/stats", headers=headers).json()["total_received"] == 125
        summary = client.get("/api/dashboard/overview", headers=headers).json()
        assert sum(row["net"] for row in summary["rows"]) == 12500
        archive = backup.create()
        backup.restore(archive, root / "restore")
        run("createdb", "recovery")
        run("pg_restore", "--exit-on-error", "--dbname=recovery", str(root / "restore/postgres.dump"))
        with closing(psycopg2.connect(dbname="recovery")) as db, db.cursor() as cursor:
            cursor.execute("SELECT SUM(amount_paise) FROM payments")
            assert cursor.fetchone()[0] == 12500
            cursor.execute("SELECT count(*) FROM booking_events")
            assert cursor.fetchone()[0] == 2
    engine.dispose()
    print("PostgreSQL migrations, stall team isolation, concurrent booking/payment, pg_dump and restore passed.")


def main():
    with tempfile.TemporaryDirectory(prefix="ganpati-postgres-") as tmp:
        root = Path(tmp)
        data = root / "db"
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        password = secrets.token_hex(24)
        pwfile = root / "password"
        pwfile.write_text(password, encoding="ascii")
        for key in list(os.environ):
            if key.startswith("PG"):
                del os.environ[key]
        os.environ.update(PGHOST="127.0.0.1", PGPORT=str(port), PGUSER="checkuser",
                          PGPASSWORD=password, PGDATABASE="postgres", PG_DUMP_PATH="pg_dump", PRODUCTION="false",
                          DATABASE_URL=f"postgresql://checkuser:{password}@127.0.0.1:{port}/postgres",
                          AUTO_BACKUP="false", BACKUP_DIR=str(root / "backups"),
                          PHOTOS_DIR=str(root / "photos"), PDFS_DIR=str(root / "pdfs"),
                          SETUP_KEY=secrets.token_hex(24), USE_CLOUD_STORAGE="false",
                          JWT_SECRET=secrets.token_hex(32), GEMINI_API_KEY="")
        run("initdb", "-D", str(data), "-U", "checkuser", "--no-locale", "-E", "UTF8",
            "--auth=scram-sha-256", "--pwfile=" + str(pwfile))
        pwfile.unlink()
        options = f"-h 127.0.0.1 -p {port}"
        if os.name != "nt":
            options += " -k " + str(root)
        run("pg_ctl", "-D", str(data), "-l", str(root / "postgres.log"), "-o", options, "-w", "start")
        try:
            exercise(root)
        finally:
            run("pg_ctl", "-D", str(data), "-m", "fast", "-w", "stop")


if __name__ == "__main__":
    main()
