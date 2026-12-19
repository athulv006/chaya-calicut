#!/usr/bin/env python3
"""
Run Chaya Calicut on your Mac WITH edit mode turned on.

Run it from the chaya-calicut folder:
    python3 tools/serve.py

Then open http://localhost:8000

It works like "python3 -m http.server 8000", plus one extra:
when you verify, move, edit, hide or add a spot in the app, your
change is saved to data/my-spots.json.

Only your own computer can reach it (127.0.0.1), and the edit buttons
never appear on the public Vercel site, because this file isn't
uploaded there.
"""

import http.server
import json
import os
import shutil
import sys

PORT = 8000
ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
MY_SPOTS = os.path.join(ROOT, "data", "my-spots.json")
MAX_BYTES = 2_000_000  # 2 MB is far more than we need


def valid(data):
    """Basic checks so a broken save can't wipe your file."""
    if not isinstance(data, dict):
        return False
    if not isinstance(data.get("edits", {}), dict):
        return False
    added = data.get("added", [])
    if not isinstance(added, list):
        return False
    for spot in added:
        if not isinstance(spot, dict) or not spot.get("name"):
            return False
        if not isinstance(spot.get("lat"), (int, float)) or not isinstance(spot.get("lng"), (int, float)):
            return False
    return True


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def end_headers(self):
        # Always serve fresh files while you're editing
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def send_json(self, code, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/api/editor":
            self.send_json(200, {"editor": True})
            return
        super().do_GET()

    def do_POST(self):
        if self.path != "/api/my-spots":
            self.send_json(404, {"error": "Not found"})
            return
        # Only accept saves from the app's own page
        origin = self.headers.get("Origin", "")
        if origin and origin not in (f"http://localhost:{PORT}", f"http://127.0.0.1:{PORT}"):
            self.send_json(403, {"error": "Not allowed"})
            return
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0 or length > MAX_BYTES:
            self.send_json(400, {"error": "Bad size"})
            return
        try:
            data = json.loads(self.rfile.read(length).decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            self.send_json(400, {"error": "Not valid JSON"})
            return
        if not valid(data):
            self.send_json(400, {"error": "Unexpected data"})
            return

        # Keep one backup of the previous version, then save
        if os.path.exists(MY_SPOTS):
            shutil.copyfile(MY_SPOTS, MY_SPOTS + ".bak")
        tmp = MY_SPOTS + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
            f.write("\n")
        os.replace(tmp, MY_SPOTS)
        self.send_json(200, {"saved": True})

    def log_message(self, fmt, *args):
        # Only print saves and errors, not every file request
        if "POST" in (args[0] if args else "") or (len(args) > 1 and str(args[1])[0] in "45"):
            super().log_message(fmt, *args)


def main():
    os.chdir(ROOT)
    try:
        server = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    except OSError:
        sys.exit(
            f"Port {PORT} is busy. Is the other server still running?\n"
            "Stop it with Ctrl + C in its Terminal window, then run this again."
        )
    print(f"Chaya Calicut with edit mode: http://localhost:{PORT}")
    print("Your changes are saved to data/my-spots.json")
    print("Press Ctrl + C to stop.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()
