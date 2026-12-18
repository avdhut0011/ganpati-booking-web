"""Verify a disposable local production server or a specified running deployment."""
import argparse
from contextlib import contextmanager
from html.parser import HTMLParser
import os
from pathlib import Path
import secrets
import socket
import tempfile
from threading import Thread
import time
from urllib.parse import urljoin, urlsplit

import httpx
import uvicorn


class Scripts(HTMLParser):
    def __init__(self):
        super().__init__()
        self.paths = []

    def handle_starttag(self, tag, attrs):
        if tag == "script" and dict(attrs).get("src", "").startswith("/assets/"):
            self.paths.append(dict(attrs)["src"])


def check(api, web, origins):
    with httpx.Client(timeout=15, trust_env=False) as http:
        for path, status in [("/api/health/live", "ok"), ("/api/health/ready", "ready")]:
            response = http.get(api + path)
            response.raise_for_status()
            if response.json()["status"] != status:
                raise RuntimeError("Unhealthy API")
        if http.get(api + "/api/bookings/").status_code != 401:
            raise RuntimeError("Booking authentication check failed")
        if http.get(api + "/uploads/").status_code != 404:
            raise RuntimeError("Upload route must be private")
        for origin in origins:
            response = http.options(api + "/api/bookings/", headers={
                "Origin": origin, "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "authorization,content-type,x-stall-id,x-season"})
            response.raise_for_status()
            if response.headers.get("access-control-allow-origin") != origin:
                raise RuntimeError(f"Missing CORS origin {origin}")
        page = http.get(web + "/admin/dashboard")
        page.raise_for_status()
        nested = http.get(web + "/admin/dashboard/stalls")
        nested.raise_for_status()
        if nested.text != page.text:
            raise RuntimeError("Dashboard route did not return the SPA")
        scripts = Scripts()
        scripts.feed(page.text)
        if not scripts.paths:
            raise RuntimeError("SPA fallback did not serve the compiled application")
        bundle = http.get(urljoin(web, scripts.paths[0]))
        bundle.raise_for_status()
        if "javascript" not in bundle.headers.get("content-type", ""):
            raise RuntimeError("Missing JavaScript bundle")
        if api != web and api not in bundle.text:
            raise RuntimeError("Frontend bundle does not reference the configured API origin")
    print("Readiness, authentication, upload privacy, CORS and web bundle passed.")


@contextmanager
def local_server():
    with tempfile.TemporaryDirectory() as tmp, socket.socket() as sock:
        root = Path(tmp)
        os.environ.update(DATABASE_URL=f"sqlite:///{root.as_posix()}/smoke.db",
                          JWT_SECRET=secrets.token_urlsafe(48), SETUP_KEY="", PRODUCTION="true",
                          CORS_ORIGINS='["https://localhost"]', AUTO_BACKUP="false",
                          USE_CLOUD_STORAGE="false", GEMINI_API_KEY="",
                          PHOTOS_DIR=str(root / "photos"), PDFS_DIR=str(root / "pdfs"))
        from app.main import app
        from app.database import engine
        sock.bind(("127.0.0.1", 0))
        server = uvicorn.Server(uvicorn.Config(app, log_level="warning", access_log=False))
        thread = Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
        thread.start()
        try:
            for _ in range(200):
                if server.started:
                    break
                if not thread.is_alive():
                    raise RuntimeError("Startup failed")
                time.sleep(0.05)
            yield "http://127.0.0.1:" + str(sock.getsockname()[1])
        finally:
            server.should_exit = True
            thread.join(timeout=10)
            engine.dispose()


def origin(value):
    url = urlsplit(value)
    if (url.username or url.password or not url.hostname or url.path not in ("", "/")
            or url.query or url.fragment or not (url.scheme == "https" or
                (url.scheme == "http" and url.hostname in ("localhost", "127.0.0.1")))):
        raise argparse.ArgumentTypeError("Use an HTTPS origin or local loopback URL")
    return value.rstrip("/")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--api", type=origin)
    parser.add_argument("--web", type=origin)
    args = parser.parse_args()
    if args.api:
        web = args.web or args.api
        check(args.api, web, ["https://localhost"] + ([web] if web != args.api else []))
    else:
        with local_server() as url:
            check(url, url, ["https://localhost"])
