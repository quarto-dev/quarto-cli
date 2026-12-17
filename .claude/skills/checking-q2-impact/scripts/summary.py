"""Summarize quarto-cli PRs by their q2 impact verdict label."""

from __future__ import annotations

import json
from typing import Any

from gh import gh_json
from q2_issues import OwnIssue, fetch_own_issues
from report import SEVERITY
from select_prs import resolve_since

REPO = "quarto-dev/quarto-cli"
# The q2 issue kind a verdict waits on: the gap's port, unclear's prerequisite.
OPEN_WORK = {"gap": "port", "unclear": "prerequisite"}


def _issue_json(issue: OwnIssue) -> dict:
    return {
        "ref": issue.ref,
        "kind": issue.kind,
        "state": issue.state,
        "state_reason": issue.state_reason,
    }


def attach_issues(
    by_verdict: dict[str, list[dict]], own: dict[int, list[OwnIssue]]
) -> dict[str, list[dict]]:
    """Add each PR's own q2 issues to its row as q2_issues."""
    return {
        verdict: [
            {
                **row,
                "q2_issues": [
                    _issue_json(issue)
                    for issue in sorted(own.get(row["number"], []), key=lambda i: i.number)
                ],
            }
            for row in rows
        ]
        for verdict, rows in by_verdict.items()
    }


def _issue_text(issue: dict) -> str:
    kind = " prerequisite" if issue["kind"] == "prerequisite" else ""
    if issue["state"] == "OPEN":
        return f"{issue['ref']}{kind} open"
    reason = (issue.get("state_reason") or "").replace("_", " ").lower()
    return f"{issue['ref']}{kind} closed" + (f" ({reason})" if reason else "")


def _closed_in_q2(verdict: str, row: dict) -> bool:
    kind = OPEN_WORK.get(verdict)
    relevant = [i for i in row.get("q2_issues", []) if i["kind"] == kind]
    return bool(relevant) and all(i["state"] == "CLOSED" for i in relevant)


def format_summary(by_verdict: dict[str, list[dict]]) -> str:
    sections = []
    for verdict in SEVERITY:
        rows = by_verdict.get(verdict, [])
        closed = sum(_closed_in_q2(verdict, row) for row in rows)
        header = f"{verdict} ({len(rows)}" + (
            f", {closed} closed in q2)" if closed else ")"
        )
        lines = [header]
        for row in rows:
            line = f"#{row['number']} {row['title']} ({row['mergedAt'][:10]})"
            issues = ", ".join(_issue_text(i) for i in row.get("q2_issues", []))
            lines.append(f"{line} {issues}" if issues else line)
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
    by_verdict = attach_issues(by_verdict, fetch_own_issues())

    if args.json:
        print(json.dumps(by_verdict, indent=2, ensure_ascii=False))
    else:
        print(format_summary(by_verdict))
    return 0
