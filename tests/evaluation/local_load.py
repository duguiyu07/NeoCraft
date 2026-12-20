"""Small, closed-loop read test for an isolated local NeoCraft fixture only."""
import argparse
import csv
import http.client
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from time import perf_counter, sleep

from probe import MEMBER, percentile, register_local, valid


def worker(port, cookie, slot, concurrency):
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
    rows = []
    try:
        for i in range(30):
            case = list(MEMBER)[(slot + i) % len(MEMBER)]
            utc = datetime.now(timezone.utc).isoformat(timespec="milliseconds")
            start = perf_counter()
            code, body = 0, b""
            try:
                conn.request("GET", MEMBER[case][0], headers={"Cookie": cookie})
                response = conn.getresponse()
                code, body = response.status, response.read()
            except (OSError, http.client.HTTPException):
                conn.close()
            elapsed = (perf_counter() - start) * 1000
            ok = code == 200 and valid(case, body)
            rows.append(dict(utc=utc, concurrency=concurrency, slot=slot, seq=i+1,
                             case=case, status=code, ok=int(ok), ms=round(elapsed, 3), B=len(body)))
            if not ok:
                break
    finally:
        conn.close()
    return rows


def main():
    cli = argparse.ArgumentParser()
    cli.add_argument("--isolated-port", type=int, required=True)
    cli.add_argument("csv")
    args = cli.parse_args()
    with open(args.csv, "x", encoding="utf-8", newline="") as f:
        cookie = register_local(args.isolated_port)
        for concurrency in (1, 2, 4):
            start = perf_counter()
            with ThreadPoolExecutor(max_workers=concurrency) as pool:
                tasks = [pool.submit(worker, args.isolated_port, cookie, slot, concurrency)
                         for slot in range(concurrency)]
                rows = [r for task in tasks for r in task.result()]
            seconds = round(perf_counter()-start, 6)
            writer = csv.DictWriter(f, fieldnames=[*rows[0], "stage_s"])
            if concurrency == 1:
                writer.writeheader()
            writer.writerows(dict(r, stage_s=seconds) for r in rows)
            f.flush()
            p95 = percentile([r["ms"] for r in rows], 95)
            print(concurrency, len(rows), seconds, round(len(rows)/seconds, 2), p95)
            if not all(r["ok"] for r in rows) or p95 > 300:
                return 1
            sleep(1)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
