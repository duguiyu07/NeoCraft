"""Optional Linux host sampling. Run on the host, with the actual egress interface."""
import argparse
import csv
import time
from datetime import datetime, timezone
from pathlib import Path


def snapshot(interface, proc=Path("/proc"), net=Path("/sys/class/net")):
    with (proc / "stat").open() as f:
        ticks = list(map(int, f.readline().split()[1:9]))
    mem = {line.split(":")[0]: int(line.split()[1])
           for line in (proc / "meminfo").read_text().splitlines()}
    tx = int((net / interface / "statistics/tx_bytes").read_text())
    return dict(total=sum(ticks), idle=ticks[3], wait=ticks[4], steal=ticks[7],
                available=mem["MemAvailable"], memory=mem["MemTotal"], tx=tx,
                clock=time.monotonic())


def delta(prev, cur):
    ticks = cur["total"] - prev["total"]
    seconds = cur["clock"] - prev["clock"]
    if seconds <= 0 or ticks <= 0 or cur["tx"] < prev["tx"]:
        raise ValueError("counter reset or invalid interval")
    pct = {k: 100 * (cur[k] - prev[k]) / ticks for k in ("idle", "wait", "steal")}
    return dict(interval_s=round(seconds, 3),
                busy_pct=round(100-sum(pct.values()), 2),
                iowait_pct=round(pct["wait"], 2), steal_pct=round(pct["steal"], 2),
                available_MiB=round(cur["available"]/1024, 2),
                memory_MiB=round(cur["memory"]/1024, 2),
                tx_Mbps=round((cur["tx"]-prev["tx"])*8/seconds/1e6, 4))


def main():
    cli = argparse.ArgumentParser()
    cli.add_argument("interface")
    cli.add_argument("csv")
    cli.add_argument("--samples", type=int, default=60)
    args = cli.parse_args()
    if args.samples < 1 or "/" in args.interface or args.interface in ("", ".", ".."):
        cli.error("choose one interface name and a positive sample count")
    prev = snapshot(args.interface)
    with open(args.csv, "x", newline="", encoding="utf-8") as f:
        for i in range(args.samples):
            time.sleep(5)
            cur = snapshot(args.interface)
            row = dict(utc=datetime.now(timezone.utc).isoformat(), **delta(prev, cur))
            if i == 0:
                writer = csv.DictWriter(f, fieldnames=row)
                writer.writeheader()
            writer.writerow(row)
            f.flush()
            prev = cur


if __name__ == "__main__":
    main()
