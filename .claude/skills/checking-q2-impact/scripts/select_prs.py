"""Select merged quarto-cli PRs and initialize a q2 impact report."""

from __future__ import annotations

import calendar
import json
import re
import sys
from datetime import date, datetime, timezone
from typing import Any

from gh import gh_json, gh_text
from report import Report, Row, write_report

REPO = "quarto-dev/quarto-cli"
PREREQUISITE_TITLE = "Prerequisite for Quarto 1 port:"
PREREQUISITE_MARKER = re.compile(r"<!-- quarto-cli-pr: (\d+) -->")
SMOKE_ALL_WORKFLOW = "Parallel Smokes Tests"
PR_FIELDS = (
    "number,title,state,mergedAt,mergedBy,mergeCommit,headRefOid,labels,"
    "closingIssuesReferences,statusCheckRollup,isCrossRepository,"
    "headRepository,headRepositoryOwner"
)


class NotMerged(ValueError):
    def __init__(self, number: int) -> None:
        self.number = number
        super().__init__(
            f"PR {number} is not merged; only merged PRs are checked"
        )


def parse_nightly(release: dict) -> tuple[str, str]:
    match = re.fullmatch(
        r"q2 nightly (?P<version>\S+) \((?P<ref>[0-9a-fA-F]+)\)",
        release.get("name", ""),
    )
    if match is None:
        raise ValueError("nightly release name does not include a build commit")
    return match.group("version"), match.group("ref")


def _check_passed(check: dict) -> bool:
    kind = check.get("__typename")
    if kind == "CheckRun":
        return check.get("conclusion") in {"SUCCESS", "SKIPPED", "NEUTRAL"}
    if kind == "StatusContext":
        return check.get("state") == "SUCCESS"
    return False


def _ci_green(rollup: list[dict]) -> bool:
    if not rollup or not all(_check_passed(check) for check in rollup):
        return False
    # Smoke-all docs run only in the Parallel Smokes workflow; the
    # feature-format matrix also names its job "Run smoke".
    return any(
        check.get("__typename") == "CheckRun"
        and check.get("workflowName") == SMOKE_ALL_WORKFLOW
        and "Run smoke" in check.get("name", "")
        and check.get("conclusion") == "SUCCESS"
        for check in rollup
    )


def build_row(pr: dict, files: list[dict]) -> Row:
    if pr.get("state") != "MERGED":
        raise NotMerged(pr["number"])

    head = pr.get("headRepository")
    head_repo = None
    if head is not None:
        owner = (pr.get("headRepositoryOwner") or {}).get("login")
        if owner and head.get("name"):
            head_repo = f"{owner}/{head['name']}"
        else:
            head_repo = head.get("nameWithOwner")

    merged_by = pr.get("mergedBy") or {}
    return Row(
        number=pr["number"],
        title=pr["title"],
        state=pr["state"],
        merged_at=pr.get("mergedAt"),
        merged_by=merged_by.get("login"),
        merge_commit=pr["mergeCommit"]["oid"],
        head_sha=pr["headRefOid"],
        head_repo=head_repo,
        labels=[label["name"] for label in pr.get("labels", [])],
        files=[item["filename"] for item in files],
        file_status={item["filename"]: item["status"] for item in files},
        linked_issues=[
            issue["number"] for issue in pr.get("closingIssuesReferences", [])
        ],
        ci_green=_ci_green(pr.get("statusCheckRollup") or []),
    )


def is_final_labelled(labels: list[str]) -> bool:
    return any(
        label.startswith("q2-impact:") and label != "q2-impact:unclear"
        for label in labels
    )


def _marked_prs(issue: dict) -> set[int]:
    if issue.get("state") != "OPEN":
        return set()
    if not issue.get("title", "").startswith(PREREQUISITE_TITLE):
        return set()
    return {
        int(match.group(1))
        for match in PREREQUISITE_MARKER.finditer(issue.get("body") or "")
    }


def blocked_prs(issues: list[dict]) -> set[int]:
    return {number for issue in issues for number in _marked_prs(issue)}


def _candidate_labels(candidate: dict) -> list[str]:
    return [
        label if isinstance(label, str) else label["name"]
        for label in candidate.get("labels", [])
    ]


def order_backlog(candidates: list[dict]) -> list[dict]:
    return sorted(
        candidates,
        key=lambda candidate: (
            "q2-impact:unclear" in _candidate_labels(candidate),
            candidate["mergedAt"],
        ),
    )


def parse_file_pages(output: str) -> list[dict]:
    """Flatten the consecutive JSON arrays emitted by gh api --paginate."""
    decoder = json.JSONDecoder()
    files: list[dict] = []
    position = 0
    while position < len(output):
        while position < len(output) and output[position].isspace():
            position += 1
        if position == len(output):
            break
        page, position = decoder.raw_decode(output, position)
        if not isinstance(page, list):
            raise ValueError("files API response is not a JSON array")
        files.extend(page)
    return files


def fetch_pr(number: int) -> dict:
    return gh_json(
        ["pr", "view", str(number), "--repo", REPO, "--json", PR_FIELDS]
    )


def fetch_files(number: int) -> list[dict]:
    output = gh_text(
        ["api", f"repos/{REPO}/pulls/{number}/files", "--paginate"]
    )
    return parse_file_pages(output)


def fetch_prerequisites() -> list[dict]:
    return gh_json(
        [
            "issue",
            "list",
            "--repo",
            "quarto-dev/q2",
            "--state",
            "open",
            "--search",
            f'in:title "{PREREQUISITE_TITLE}"',
            "--limit",
            "1000",
            "--json",
            "number,title,state,body",
        ]
    )


def resolve_since(value: str) -> str:
    try:
        datetime.strptime(value, "%Y-%m-%d")
        return value
    except ValueError:
        output = gh_text(
            [
                "api",
                f"repos/{REPO}/commits/{value}",
                "--jq",
                ".commit.committer.date",
            ]
        )
        return output.strip()[:10]


def _query_backlog(search: str) -> list[dict]:
    return gh_json(
        [
            "pr",
            "list",
            "--repo",
            REPO,
            "--state",
            "merged",
            "--base",
            "main",
            "--search",
            search,
            "--limit",
            "1000",
            "--json",
            "number,mergedAt,labels",
        ]
    )


def backlog_candidates(since: str) -> list[dict]:
    candidates = _query_backlog(f"merged:>={since}")
    if len(candidates) < 1000:
        return candidates

    start = date.fromisoformat(since)
    today = datetime.now(timezone.utc).date()
    by_number: dict[int, dict] = {}
    while start <= today:
        end = date(start.year, start.month, calendar.monthrange(start.year, start.month)[1])
        end = min(end, today)
        for candidate in _query_backlog(f"merged:{start}..{end}"):
            by_number[candidate["number"]] = candidate
        if start.month == 12:
            start = date(start.year + 1, 1, 1)
        else:
            start = date(start.year, start.month + 1, 1)
    return list(by_number.values())


def _new_report(args: Any) -> Report:
    if bool(args.q2) != bool(args.q2_ref):
        raise ValueError("--q2 and --q2-ref must be given together")
    if args.q2:
        q2_version = ""
        q2_ref = args.q2_ref
    else:
        release = gh_json(
            ["release", "view", "nightly", "--repo", "quarto-dev/q2", "--json", "name"]
        )
        q2_version, q2_ref = parse_nightly(release)
    return Report(
        version=1,
        created=datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        q2_version=q2_version,
        q2_ref=q2_ref,
        q2_bin=args.q2,
        strand_source=None,
        rows={},
    )


def cli(args: Any) -> int:
    try:
        report = _new_report(args)
        prerequisites = fetch_prerequisites()
        blocked = blocked_prs(prerequisites)
        if args.backlog:
            since = resolve_since(args.since or "v1.11.6")
            candidates = backlog_candidates(since)
            eligible = [
                candidate
                for candidate in candidates
                if candidate["number"] not in blocked
                and (
                    args.recheck
                    or not is_final_labelled(_candidate_labels(candidate))
                )
            ]
            for issue in prerequisites:
                for number in sorted(_marked_prs(issue)):
                    if any(c["number"] == number for c in candidates):
                        print(
                            f"skipped PR {number}: open prerequisite "
                            f"quarto-dev/q2#{issue['number']}: {issue['title']}"
                        )
            selected = order_backlog(eligible)[: args.limit]
            numbers = [candidate["number"] for candidate in selected]
        else:
            if args.pr is None:
                raise ValueError("select requires a PR number or --backlog")
            numbers = [args.pr]
            blocking_issue = next(
                (
                    issue
                    for issue in prerequisites
                    if args.pr in _marked_prs(issue)
                ),
                None,
            )
            if blocking_issue is not None:
                print(
                    f"PR {args.pr} is blocked by open prerequisite "
                    f"quarto-dev/q2#{blocking_issue['number']}: "
                    f"{blocking_issue['title']}"
                )

        for number in numbers:
            row = build_row(fetch_pr(number), fetch_files(number))
            report.rows[str(number)] = row
    except NotMerged as error:
        print(str(error), file=sys.stderr)
        return 2
    except ValueError as error:
        print(str(error), file=sys.stderr)
        return 2

    write_report(args.report, report)
    print(args.report)
    return 0
