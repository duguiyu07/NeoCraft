"""Bounded GET sampling with optional local signup. Requires Python 3.11+ and curl 8.4+."""
import argparse
import csv
import http.client
import json
import math
import secrets
import subprocess
import time
from datetime import datetime, timezone
from pathlib import Path

LIVE = "https://cr.salmon-isle.com"
ARTICLE = "longquan-celadon"
# path, local and public P95 budgets (ms), maximum transferred body (KiB)
CASES = {
    "health": ("/api/healthz", 150, 600, 1),
    "guide": ("/api/healthz/guide", 250, 900, 1),
    "home": ("/", 500, 1500, 128),
    "account": ("/api/account", 150, 600, 1),
    "agreement": ("/agreement/", 500, 1500, 128),
    "game": ("/game/", 500, 1500, 128),
}
MEMBER = {
    "globe": ("/api/posts/globe", 300, 1200, 128),
    "discover": ("/api/posts/discover?limit=12", 300, 1200, 128),
    "read": ("/api/content/post/" + ARTICLE, 300, 1200, 128),
}
ALL = CASES | MEMBER
ROUNDS = 20


def valid(case, body):
    try:
        if case in ("home", "game", "agreement"):
            html = body.decode().lower()
            return "<html" in html and "neocraft" in html and "</html>" in html
        obj = json.loads(body)
        if case == "account":
            return obj["user"] is None and obj["backend"] is False
        if case == "health":
            return obj["ok"] is True
        if case == "guide":
            return all(obj[k] is True for k in ("ok", "modelReady", "quotaReady"))
        if case == "globe":
            return isinstance(obj, list) and any(x["slug"] == ARTICLE for x in obj)
        if case == "discover":
            items = obj["items"]
            return (isinstance(items, list) and 1 <= len(items) <= 12
                    and all(x["id"] and x["title"] for x in items)
                    and len({x["id"] for x in items}) == len(items))
        if case == "read":
            return obj["metadata"]["slug"] == ARTICLE and "工艺流程" in obj["markdown"]
    except (ValueError, TypeError, KeyError):
        return False
    return False


def register_local(port):
    password = secrets.token_hex(16)
    payload = dict(username="eval"+secrets.token_hex(5), password=password,
                   confirmPassword=password, agreementAccepted=True)
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=8)
    try:
        conn.request("POST", "/api/account/register", json.dumps(payload),
                     {"Origin": f"http://127.0.0.1:{port}", "Content-Type": "application/json"})
        response = conn.getresponse()
        if response.status != 200 or not response.getheader("Set-Cookie"):
            raise RuntimeError(f"local registration failed ({response.status})")
        return response.getheader("Set-Cookie").split(";", 1)[0]
    finally:
        conn.close()


def fetch(origin, case, number, cookie=None):
    start = datetime.now(timezone.utc).isoformat(timespec="milliseconds")
    # Discard bodies after checking them. Never follow redirects or load .curlrc.
    fmt = r"\n%{response_code} %{time_namelookup} %{time_connect} %{time_appconnect} %{time_starttransfer} %{time_total} %{size_download}"
    cmd = ["curl", "-q", "-sS", "--compressed", "--max-time", "8",
           "--max-filesize", "524288", "-A", "NeoCraft-Evaluation/1.0", "-w", fmt]
    if origin != LIVE:
        cmd.extend(["--noproxy", "*"])
    if cookie:
        cmd.extend(["-H", "@-"])
    p = subprocess.run([*cmd, origin + ALL[case][0]], capture_output=True,
                       input=f"Cookie: {cookie}\n".encode() if cookie else b"")
    body, _, metrics = p.stdout.rpartition(b"\n")
    code, *times, size = metrics.split()
    ok = p.returncode == 0 and int(code) == 200 and valid(case, body)
    return dict(utc=start, origin=origin, round=number, case=case, curl=p.returncode,
                status=int(code), ok=int(ok), **dict(zip(
                    ("dns_ms", "connect_ms", "tls_ms", "ttfb_ms", "total_ms"),
                    [round(float(v)*1000, 3) for v in times], strict=True)),
                wire_body_B=int(size), decoded_B=len(body))


def percentile(values, pct):
    return sorted(values)[math.ceil(pct * len(values) / 100) - 1]


def summarize(rows):
    if not rows:
        raise ValueError("empty sample")
    origin = rows[0]["origin"]
    cases = MEMBER if rows[0]["case"] in MEMBER else CASES
    if any(r["origin"] != origin or r["case"] not in cases for r in rows):
        raise ValueError("mixed origins or unknown case")
    results = {}
    for case, (_, local, live, kib) in cases.items():
        group = [r for r in rows if r["case"] == case]
        good = [r for r in group if int(r["ok"]) == 1 and int(r["status"]) == 200
                and int(r["curl"]) == 0]
        durations = [float(r["total_ms"]) for r in good]
        complete = [int(r["round"]) for r in group] == list(range(1, ROUNDS + 1))
        limit = live if origin == LIVE else local
        peak = max((int(r["wire_body_B"]) for r in group), default=0)
        p95 = percentile(durations, 95) if good else None
        results[case] = dict(n=len(group), success=len(good),
            errors_5xx=sum(500 <= int(r["status"]) < 600 for r in group),
            p50=percentile(durations, 50) if good else None, p95=p95,
            max_ms=max(durations, default=None),
            ttfb95=percentile([float(r["ttfb_ms"]) for r in good], 95) if good else None,
            total_B=sum(int(r["wire_body_B"]) for r in group), max_B=peak,
            pass_gate=complete and len(good) == ROUNDS and p95 <= limit and peak <= kib*1024)
    return results


def collect(origin, path, register_port=None):
    rows = []
    strikes = 0
    with path.open("x", newline="", encoding="utf-8") as f:
        cookie = register_local(register_port) if register_port else None
        for i in range(ROUNDS):
            for case in (MEMBER if cookie else CASES):
                if rows:
                    time.sleep(1.5 if origin == LIVE else .15)
                row = fetch(origin, case, i+1, cookie)
                if not rows:
                    writer = csv.DictWriter(f, fieldnames=row)
                    writer.writeheader()
                rows.append(row)
                writer.writerow(row)
                f.flush()
                strikes = 0 if row["ok"] and row["total_ms"] < 3000 else strikes + 1
                if strikes >= 2 or row["status"] in (429, 503) or row["curl"] == 63:
                    return rows
    return rows


def main():
    cli = argparse.ArgumentParser()
    mode = cli.add_mutually_exclusive_group(required=True)
    mode.add_argument("--live", action="store_true")
    mode.add_argument("--local-port", type=int)
    cli.add_argument("--register-local", action="store_true")
    mode.add_argument("--replay", action="store_true")
    cli.add_argument("csv", type=Path)
    args = cli.parse_args()
    if args.register_local and args.local_port is None:
        cli.error("registration requires an isolated --local-port")
    if args.replay:
        with args.csv.open(encoding="utf-8") as f:
            rows = list(csv.DictReader(f))
    else:
        if not args.live and not 1 <= args.local_port <= 65535:
            cli.error("invalid port")
        rows = collect(LIVE if args.live else f"http://127.0.0.1:{args.local_port}", args.csv,
                       args.local_port if args.register_local else None)
    results = summarize(rows)
    print(json.dumps(results, indent=2))
    return 0 if all(r["pass_gate"] for r in results.values()) else 1


if __name__ == "__main__":
    raise SystemExit(main())
