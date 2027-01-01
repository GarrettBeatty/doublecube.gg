"""Tiny HTTP wrapper around stock `gnubg -t -q` for Cloudflare Containers."""

from __future__ import annotations

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import re
import shutil
import subprocess
import sys

GNUBG_BIN = shutil.which("gnubg") or "/usr/games/gnubg"

XGID_RE = re.compile(
    r"^(?:XGID=)?[-A-Oa-o]{26}:[0-6]:(?:-1|0|1):(?:-1|1):(?:00|[1-6]{2}|D|B|R):\d{1,2}:\d{1,2}:[01]:\d{1,2}:\d{1,2}$"
)

# Example checker play line:
#  1. Cubeful 2-ply    24/13                        Eq.: +0.184
#     0.542 0.161 0.008 - 0.458 0.112 0.004
PLAY_HEAD_RE = re.compile(
    r"^\s*(\d+)\.\s+(?:Cubeful|Cubeless)\s+(\d+)-ply\s+(.+?)\s+Eq\.:\s*([+-]?\d+\.\d+)(?:\s*\(\s*([+-]?\d+\.\d+)\s*\))?\s*$"
)
PROBS_RE = re.compile(
    r"^\s*(\d+\.\d+)\s+(\d+\.\d+)\s+(\d+\.\d+)\s*-\s*(\d+\.\d+)\s+(\d+\.\d+)\s+(\d+\.\d+)\s*$"
)
CUBE_ACTION_RE = re.compile(r"^\s*Proper cube action:\s*(.+?)\s*$", re.IGNORECASE)
CUBE_ROW_RE = re.compile(
    r"^\s*(\d+)\.\s+(No double|Double,\s*take|Double,\s*pass|Too good to double,\s*pass|Too good to double,\s*take)\s+([+-]?\d+\.\d+)(?:\s*\(\s*([+-]?\d+\.\d+)\s*\))?\s*$",
    re.IGNORECASE,
)


def normalize_xgid(raw: str) -> str | None:
    text = raw.strip()
    if not XGID_RE.match(text):
        return None
    return text if text.startswith("XGID=") else f"XGID={text}"


def parse_hint_output(output: str, has_dice: bool) -> dict:
    lines = output.splitlines()
    if has_dice:
        plays = []
        i = 0
        while i < len(lines):
            m = PLAY_HEAD_RE.match(lines[i])
            if m:
                rank, ply, notation, eq, diff = m.groups()
                probs = None
                if i + 1 < len(lines):
                    pm = PROBS_RE.match(lines[i + 1])
                    if pm:
                        w, wg, wbg, l, lg, lbg = (float(x) for x in pm.groups())
                        probs = {
                            "win": w,
                            "winGammon": wg,
                            "winBackgammon": wbg,
                            "loseGammon": lg,
                            "loseBackgammon": lbg,
                        }
                        i += 1
                plays.append(
                    {
                        "rank": int(rank),
                        "ply": int(ply),
                        "notation": notation.strip(),
                        "equity": float(eq),
                        "diff": float(diff) if diff is not None else 0.0,
                        **({"chances": probs} if probs else {}),
                    }
                )
            i += 1
        return {"kind": "play", "plays": plays[:5]}

    action = None
    rows = []
    probs = None
    for line in lines:
        am = CUBE_ACTION_RE.match(line)
        if am:
            action = am.group(1).strip()
            continue
        rm = CUBE_ROW_RE.match(line)
        if rm:
            _, label, eq, diff = rm.groups()
            rows.append(
                {
                    "label": label.strip(),
                    "equity": float(eq),
                    "diff": float(diff) if diff is not None else 0.0,
                }
            )
            continue
        if probs is None:
            pm = PROBS_RE.match(line)
            if pm:
                w, wg, wbg, _, lg, lbg = (float(x) for x in pm.groups())
                probs = {
                    "win": w,
                    "winGammon": wg,
                    "winBackgammon": wbg,
                    "loseGammon": lg,
                    "loseBackgammon": lbg,
                }
    return {
        "kind": "cube",
        "action": action or "No double",
        "rows": rows,
        **({"chances": probs} if probs else {}),
    }


def run_gnubg(xgid: str, plies: int) -> dict:
    dice_field = xgid.split(":")[4]
    has_dice = bool(re.match(r"^[1-6]{2}$", dice_field))
    script = "\n".join(
        [
            "set output matchpc off",
            f"set eval chequerplay eval plies {plies}",
            f"set eval cubedecision eval plies {plies}",
            f"set xgid {xgid}",
            "hint 5",
            "quit",
            "",
        ]
    )
    proc = subprocess.run(
        [GNUBG_BIN, "-t", "-q"],
        input=script,
        text=True,
        capture_output=True,
        timeout=12,
        check=False,
    )
    combined = (proc.stdout or "") + "\n" + (proc.stderr or "")
    parsed = parse_hint_output(combined, has_dice)
    return {"engine": "gnubg", "plies": plies, **parsed}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt: str, *args) -> None:
        # Keep logs quiet and free of user positions.
        pass

    def _send(self, status: int, body: dict) -> None:
        payload = json.dumps(body).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def do_GET(self) -> None:
        if self.path == "/health":
            self._send(200, {"ok": True})
        else:
            self._send(404, {"error": "Not found"})

    def do_POST(self) -> None:
        if self.path != "/analyze":
            return self._send(404, {"error": "Not found"})
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length <= 0 or length > 1024:
                return self._send(400, {"error": "Invalid request size"})
            data = json.loads(self.rfile.read(length).decode("utf-8"))
        except Exception:
            return self._send(400, {"error": "Invalid JSON"})

        xgid = normalize_xgid(str(data.get("xgid", "")))
        if not xgid:
            return self._send(400, {"error": "Invalid XGID"})
        raw_plies = data.get("plies", 2)
        plies = raw_plies if isinstance(raw_plies, int) and raw_plies in (0, 1, 2) else 2

        try:
            result = run_gnubg(xgid, plies)
            self._send(200, result)
        except subprocess.TimeoutExpired:
            self._send(504, {"error": "Analysis timed out"})
        except Exception as exc:
            print(f"gnubg error: {exc}", file=sys.stderr, flush=True)
            self._send(500, {"error": "Analysis failed"})


if __name__ == "__main__":
    server = ThreadingHTTPServer(("0.0.0.0", 8080), Handler)
    server.serve_forever()
