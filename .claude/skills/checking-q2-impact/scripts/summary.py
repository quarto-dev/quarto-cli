"""Summarize quarto-cli PRs by their q2 impact verdict label."""

from __future__ import annotations

import json
from typing import Any

from gh import gh_json
from report import SEVERITY
from select_prs import resolve_since

REPO = "quarto-dev/quarto-cli"


def format_summary(by_verdict: dict[str, list[dict]]) -> str:
    sections = []
    for verdict in SEVERITY:
        rows = by_verdict.get(verdict, [])
        lines = [f"{verdict} ({len(rows)})"]
        lines.extend(
            f"#{row['number']} {row['title']} ({row['mergedAt'][:10]})"
            for row in rows
        )
        sections.append("\n".join(lines))
    return "\n\n".join(sections)


def cli(args: Any) -> int:
    since = resolve_since(args.since) if args.since else None
    by_verdict: dict[str, list[dict]] = {}
    for verdict in SEVERITY:
        rows = gh_json(
            [
                "pr",
                "list",
                "--repo",
                REPO,
                "--state",
                "merged",
                "--label",
                f"q2-impact:{verdict}",
                "--limit",
                "1000",
                "--json",
                "number,title,mergedAt",
            ]
        )
        if since:
            rows = [row for row in rows if row["mergedAt"][:10] >= since]
        by_verdict[verdict] = rows

    if args.json:
        print(json.dumps(by_verdict, indent=2, ensure_ascii=False))
    else:
        print(format_summary(by_verdict))
    return 0
