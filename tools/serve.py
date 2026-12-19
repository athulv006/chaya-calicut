#!/usr/bin/env python3
"""
Run Chaya Calicut on your Mac WITH edit mode turned on.

Run it from the chaya-calicut folder:
    python3 tools/serve.py

Then open http://localhost:8000

It works like "python3 -m http.server 8000", plus:
- when you verify, move, edit, hide or add a spot in the app, your
  change is saved to data/my-spots.json
- it fetches the spots people suggested (from Supabase), so you can
  approve or reject them. That needs tools/supabase.json, which holds
  your SECRET key. Keep that file private: it is never uploaded to
  GitHub or Vercel.

Only your own computer can reach it (127.0.0.1), and the edit buttons
never appear on the public Vercel site, because this file isn't
uploaded there.
"""

import http.server
import json
import os
import re
import shutil
import subprocess
import sys

PORT = 8000
ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
MY_SPOTS = os.path.join(ROOT, "data", "my-spots.json")
SUPABASE_FILE = os.path.join(ROOT, "tools", "supabase.json")
MAX_BYTES = 2_000_000  # 2 MB is far more than we need
UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")


def supabase_settings():
    """Returns (url, secret_key) from tools/supabase.json, or (None, None)."""
    try:
        with open(SUPABASE_FILE, encoding="utf-8") as f:
            cfg = json.load(f)
        url = str(cfg.get("url", "")).rstrip("/")
        key = str(cfg.get("secret_key", ""))
        if url.startswith("https://") and key:
            return url, key
    except (OSError, ValueError):
        pass
    return None, None


def supabase_request(method, path, body=None):
    """Call Supabase's REST API with your secret key. Returns (status, data)."""
    url, key = supabase_settings()
    if not url:
        return 0, None
    cmd = ["curl", "-sS", "-m", "30", "-X", method, "-w", "\n%{http_code}",
           "-H", f"apikey: {key}", "-H", "Content-Type: application/json"]
    if not key.startswith("sb_"):
        # Older "service_role" keys also go in the Authorization header
        cmd += ["-H", f"Authorization: Bearer {key}"]
    if body is not None:
        cmd += ["-H", "Prefer: return=minimal", "--data", json.dumps(body)]
    cmd.append(url + path)
    result = subprocess.run(cmd, capture_output=True)
    text = result.stdout.decode("utf-8", "replace")
    content, _, status = text.rpartition("\n")
    try:
        code = int(status)
    except ValueError:
        code = 0
    try:
        data = json.loads(content) if content.strip() else None
    except ValueError:
        data = None
    return code, data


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
            self.send_json(200, {"editor": True, "suggestions": supabase_settings()[0] is not None})
            return
        if self.path == "/api/suggestions":
            if supabase_settings()[0] is None:
                self.send_json(200, {"configured": False, "suggestions": []})
                return
            code, data = supabase_request(
                "GET", "/rest/v1/suggestions?status=eq.pending&order=created_at.asc&limit=200"
            )
            if code == 200 and isinstance(data, list):
                self.send_json(200, {"configured": True, "suggestions": data})
            else:
                self.send_json(502, {"error": f"Supabase answered {code}. Check tools/supabase.json."})
            return
        super().do_GET()

    def do_POST(self):
        # Only accept changes from the app's own page
        origin = self.headers.get("Origin", "")
        if origin and origin not in (f"http://localhost:{PORT}", f"http://127.0.0.1:{PORT}"):
            self.send_json(403, {"error": "Not allowed"})
            return
        m = re.match(r"^/api/suggestions/([0-9a-f-]+)$", self.path)
        if m:
            self.set_suggestion_status(m.group(1))
            return
        if self.path != "/api/my-spots":
            self.send_json(404, {"error": "Not found"})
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

    def set_suggestion_status(self, sid):
        """Mark a suggestion approved or rejected in Supabase."""
        if not UUID.match(sid):
            self.send_json(400, {"error": "Bad id"})
            return
        length = int(self.headers.get("Content-Length") or 0)
        try:
            body = json.loads(self.rfile.read(min(length, 1000)).decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            body = {}
        status = body.get("status")
        if status not in ("approved", "rejected"):
            self.send_json(400, {"error": "Status must be approved or rejected"})
            return
        code, _ = supabase_request("PATCH", f"/rest/v1/suggestions?id=eq.{sid}", {"status": status})
        if code in (200, 204):
            self.send_json(200, {"saved": True})
        else:
            self.send_json(502, {"error": f"Supabase answered {code}"})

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
    if supabase_settings()[0]:
        print("Suggestions: connected to Supabase")
    else:
        print("Suggestions: off (no tools/supabase.json yet)")
    print("Press Ctrl + C to stop.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()
