import json
import os
import socket
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path


ROOT = Path(__file__).resolve().parents[3]


def request(base, method, path, payload=None, cookie=None):
    body = json.dumps(payload).encode() if payload is not None else None
    headers = {"Content-Type": "application/json"}
    if cookie:
        headers["Cookie"] = cookie
    http_request = urllib.request.Request(base + path, data=body, headers=headers, method=method)
    try:
        response = urllib.request.urlopen(http_request, timeout=3)
    except urllib.error.HTTPError as error:
        response = error
    with response:
        content = response.read().decode()
        return response.status, json.loads(content), response.headers.get("Set-Cookie")


def run_server(db_path, port):
    env = {**os.environ, "PORT": str(port), "SQLITE_PATH": str(db_path)}
    process = subprocess.Popen(
        ["node", "--experimental-strip-types", "server/start.mjs"],
        cwd=ROOT,
        env=env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    for _ in range(80):
        try:
            status, _, _ = request(f"http://127.0.0.1:{port}", "GET", "/api/v1/trips")
            if status == 200:
                return process
        except (urllib.error.URLError, TimeoutError):
            time.sleep(0.025)
    process.terminate()
    raise RuntimeError("Server did not start")


with tempfile.TemporaryDirectory() as directory:
    database = Path(directory) / "trip.sqlite"
    with socket.socket() as unused_port:
        unused_port.bind(("127.0.0.1", 0))
        port = unused_port.getsockname()[1]
    base = f"http://127.0.0.1:{port}"
    process = run_server(database, port)
    try:
        status, created, set_cookie = request(base, "POST", "/api/v1/trips", {
            "name": "  альбина  ",
            "startDate": "2028-02-28",
            "endDate": "2028-03-01",
        })
        assert status == 201 and created["name"] == "альбина"
        cookie = set_cookie.split(";")[0]
        status, detail, _ = request(base, "GET", f"/api/v1/trips/{created['id']}", cookie=cookie)
        assert status == 200
        assert [day["date"] for day in detail["days"]] == ["2028-02-28", "2028-02-29", "2028-03-01"]
        status, other, _ = request(base, "GET", "/api/v1/trips")
        assert status == 200 and other["trips"] == []
        status, _, _ = request(base, "GET", f"/api/v1/trips/{created['id']}")
        assert status == 404
        print("Python client: create, leap days, foreign-session 404 — PASS")
    finally:
        process.terminate()
        process.wait(timeout=5)
    process = run_server(database, port)
    try:
        status, listing, _ = request(base, "GET", "/api/v1/trips", cookie=cookie)
        assert status == 200 and len(listing["trips"]) == 1
        assert listing["trips"][0]["id"] == created["id"]
        print("Python client: reopen persisted SQLite after server restart — PASS")
    finally:
        process.terminate()
        process.wait(timeout=5)
