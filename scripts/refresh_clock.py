#!/usr/bin/env python3
"""Start the refresh on time, despite GitHub's late scheduler.

GitHub starts scheduled workflows hours late and skips some outright: over 98
slots to Dec. 23, 2026, the typical refresh began about six hours late and 18
never ran. So no schedule triggers the refresh directly. Two "clock" workflows
ask for an hourly start and get a few each a day, at unpredictable times.
Whenever one does start, it runs this script, which:

  - starts the refresh now, if the latest slot has not been served;
  - otherwise, if the next slot is within MAX_WAIT, waits for it, then starts
    the refresh unless the other clock already has;
  - otherwise exits.

Needs GH_TOKEN with actions:write and GITHUB_REPOSITORY.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import time
from datetime import datetime, timedelta, timezone

SLOTS_UTC = (11, 20)              # 6 a.m. and 3 p.m. EST; an hour later in EDT
MAX_WAIT = timedelta(hours=5.5)   # a GitHub job is killed at 6 hours
MAX_TRIES = 2                     # per slot, so a broken scraper can't loop
REFRESH = "refresh.yml"


def slots_around(now: datetime) -> tuple[datetime, datetime]:
    """(latest slot at or before now, next slot after now)."""
    day = now.replace(hour=0, minute=0, second=0, microsecond=0)
    slots = [day + timedelta(days=d, hours=h) for d in (-1, 0, 1) for h in SLOTS_UTC]
    return max(s for s in slots if s <= now), min(s for s in slots if s > now)


def served(slot: datetime, runs: list[dict]) -> bool:
    """A refresh started since the slot and is running or succeeded, or enough
    have failed that retrying again is pointless before the next slot."""
    since = [r for r in runs if parse(r["createdAt"]) >= slot]
    return (any(r["status"] != "completed" or r["conclusion"] == "success" for r in since)
            or len(since) >= MAX_TRIES)


def decide(now: datetime, runs: list[dict]) -> tuple[str, datetime]:
    last, nxt = slots_around(now)
    if not served(last, runs):
        return "start", last
    if nxt - now <= MAX_WAIT:
        return "wait", nxt
    return "exit", nxt


def parse(ts: str) -> datetime:
    return datetime.fromisoformat(ts.replace("Z", "+00:00"))


def gh(*args: str) -> str:
    return subprocess.run(["gh", *args, "-R", os.environ["GITHUB_REPOSITORY"]],
                          check=True, capture_output=True, text=True).stdout


def runs_of(workflow: str) -> list[dict]:
    return json.loads(gh("run", "list", "-w", workflow, "-L", "20", "--json",
                         "databaseId,createdAt,status,conclusion"))


def main() -> int:
    me, workflow = int(os.environ["GITHUB_RUN_ID"]), os.environ["CLOCK_WORKFLOW"]
    if any(r["status"] == "in_progress" and r["databaseId"] < me for r in runs_of(workflow)):
        print("An earlier run of this clock is already waiting.")
        return 0

    now = datetime.now(timezone.utc)
    action, slot = decide(now, runs_of(REFRESH))
    print(f"{now:%Y-%m-%d %H:%M} UTC: {action} (slot {slot:%Y-%m-%d %H:%M} UTC)", flush=True)
    if action == "exit":
        return 0
    if action == "wait":
        # The second clock wakes a few minutes later, so it sees the first's run.
        wake = slot + timedelta(minutes=int(os.environ.get("CLOCK_OFFSET_MIN", "0")))
        time.sleep(max(0, (wake - datetime.now(timezone.utc)).total_seconds()))
        if served(slot, runs_of(REFRESH)):
            print("Already started by the other clock.")
            return 0
    gh("workflow", "run", REFRESH, "--ref", "main")
    print("Refresh started.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
