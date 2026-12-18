"""Daily server-local snapshots. Never serve archives through HTTP."""
from contextlib import closing
from datetime import datetime, timedelta, timezone
from hashlib import sha256
import json
import logging
import os
from pathlib import Path
import re
import sqlite3
import subprocess
import tempfile
import time
from zipfile import ZipFile, ZIP_DEFLATED

from app.config import settings
from app.database import engine

IST = timezone(timedelta(hours=5, minutes=30))
log = logging.getLogger("uvicorn.error")


def location():
    root = Path(settings.BACKUP_DIR).resolve()
    for public in (settings.UPLOAD_DIR, settings.PDFS_DIR, settings.PHOTOS_DIR,
                   Path(__file__).resolve().parents[3] / "frontend" / "dist"):
        if root.is_relative_to(Path(public).resolve()):
            raise ValueError("Choose a private backup directory")
    return root


def archives():
    return sorted(location().glob("ganpati-*.gbbackup"), key=lambda f: f.stat().st_mtime, reverse=True)


def status():
    files = archives()
    return {"automatic": settings.AUTO_BACKUP, "count": len(files),
            "latest": datetime.fromtimestamp(files[0].stat().st_mtime, IST).isoformat() if files else None,
            "failed": (location() / ".failed").exists()}


def check_database(path):
    with closing(sqlite3.connect(path)) as conn:
        if conn.execute("PRAGMA integrity_check").fetchone() != ("ok",):
            raise ValueError("SQLite integrity check failed")


def snapshot_db(folder):
    url = engine.url
    if engine.dialect.name == "sqlite":
        if not url.database or not Path(url.database).is_file():
            raise ValueError("SQLite database not found")
        dest = folder / "ganpati.db"
        with closing(sqlite3.connect(Path(url.database).resolve().as_uri() + "?mode=ro", uri=True)) as source:
            with closing(sqlite3.connect(dest)) as target:
                source.backup(target, pages=512)
        check_database(dest)
    else:
        dest = folder / "postgres.dump"
        env = os.environ.copy()
        for name, value in (("PGHOST", url.host), ("PGPORT", url.port), ("PGUSER", url.username),
                            ("PGPASSWORD", url.password), ("PGDATABASE", url.database),
                            ("PGSSLMODE", url.query.get("sslmode"))):
            if value is not None:
                env[name] = str(value)
        subprocess.run([settings.PG_DUMP_PATH, "--no-password", "--format=custom", "--file", str(dest)],
                       env=env, check=True, timeout=3600)
    return dest


def stream(source, output=None):
    checksum = sha256()
    for chunk in iter(lambda: source.read(1024 * 1024), b""):
        checksum.update(chunk)
        if output:
            output.write(chunk)
    return checksum.hexdigest()


def verify(archive, destination=None):
    with ZipFile(archive) as z:
        manifest = json.loads(z.read("manifest.json"))
        if (not isinstance(manifest, dict) or len(z.namelist()) != len(manifest) + 1
                or set(z.namelist()) != set(manifest) | {"manifest.json"}
                or len({"ganpati.db", "postgres.dump"} & manifest.keys()) != 1):
            raise ValueError("Incomplete archive")
        for name, digest in manifest.items():
            if not re.fullmatch(r"ganpati[.]db|postgres[.]dump|(?:photos|pdfs)/[a-zA-Z0-9_-]+[.](?:pdf|jpg|png|jpeg|webp)", name):
                raise ValueError("Unexpected archive entry")
            with z.open(name) as source:
                if destination:
                    target = destination / name
                    target.parent.mkdir(exist_ok=True)
                    with target.open("xb") as output:
                        actual = stream(source, output)
                else:
                    actual = stream(source)
            if digest != actual:
                raise ValueError("Checksum mismatch")


def restore(archive, destination):
    destination = Path(destination).resolve()
    if destination.exists():
        raise FileExistsError("Choose a new restore directory")
    verify(archive)
    destination.mkdir(mode=0o700, parents=True)
    verify(archive, destination)
    database = destination / "ganpati.db"
    if database.exists():
        check_database(database)


def create(*, automatic=False):
    root = location()
    root.mkdir(parents=True, exist_ok=True, mode=0o700)
    now = datetime.now(IST)
    name = now.strftime("ganpati-%Y%m%d-auto" if automatic else "ganpati-%Y%m%d-%H%M%S-%f")
    final = root / (name + ".gbbackup")
    lock = root / ".writing"
    if automatic and final.exists():
        return final
    try:
        if lock.exists() and time.time() - lock.stat().st_mtime > 7200:
            lock.unlink(missing_ok=True)
        lock.touch(exist_ok=False)
    except FileExistsError:
        return None
    try:
        if automatic and final.exists():
            return final
        with tempfile.TemporaryDirectory(dir=root) as tmp:
            folder = Path(tmp)
            db = snapshot_db(folder)
            partial = folder / "snapshot.zip"
            manifest = {}
            with ZipFile(partial, "w", compression=ZIP_DEFLATED) as z:
                def add(path, name):
                    with path.open("rb") as source, z.open(name, "w", force_zip64=True) as output:
                        manifest[name] = stream(source, output)
                add(db, db.name)
                for label, directory in (("photos", settings.PHOTOS_DIR), ("pdfs", settings.PDFS_DIR)):
                    for file in Path(directory).iterdir():
                        if file.is_file() and not file.is_symlink() and file.suffix in (".jpg", ".pdf", ".png", ".jpeg", ".webp"):
                            add(file, f"{label}/{file.name}")
                z.writestr("manifest.json", json.dumps(manifest))
            verify(partial)
            partial.chmod(0o600)
            partial.replace(final)
        (root / ".failed").unlink(missing_ok=True)
        return final
    except Exception:
        (root / ".failed").touch()
        raise
    finally:
        lock.unlink(missing_ok=True)


def worker(stop):
    while not stop.is_set():
        try:
            create(automatic=True)
        except Exception:
            log.exception("Daily backup failed. Retrying in 15 minutes.")
        stop.wait(900)
