"""Select merged quarto-cli PRs and initialize a q2 impact report."""

from __future__ import annotations

import calendar
import json
import re
import sys
from collections.abc import Callable
from datetime import date, datetime, timezone
from typing import Any

from gh import gh_json, gh_text
from q2_issues import OwnIssue, fetch_own_issues, fix_in_nightly
from report import Report, Row, write_report

REPO = "quarto-dev/quarto-cli"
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


def _candidate_labels(candidate: dict) -> list[str]:
    return [
        label if isinstance(label, str) else label["name"]
        for label in candidate.get("labels", [])
    ]


def blocking_issue(issues: list[OwnIssue]) -> OwnIssue | None:
    """An open prerequisite issue among a PR's own q2 issues."""
    return next(
        (i for i in issues if i.kind == "prerequisite" and i.state == "OPEN"), None
    )


def plan_backlog(
    candidates: list[dict],
    own: dict[int, list[OwnIssue]],
    *,
    recheck: bool,
    nightly_ref: str,
    contains: Callable[[OwnIssue], bool],
) -> tuple[list[dict], list[str], dict[int, str]]:
    """Eligible candidates in selection order, a message per skipped PR, and a
    message per reselected gap PR.

    Order: gap PRs whose own port issue q2 closed as completed with the fix in
    the pinned nightly, then unchecked PRs, then recurring unclear rows.
    A prerequisite blocks while open, and while closed as completed with the
    fix not yet in the nightly."""
    tiers: list[tuple[int, str, dict]] = []
    messages: list[str] = []
    rechecks: dict[int, str] = {}
    for candidate in sorted(candidates, key=lambda c: (c["mergedAt"], c["number"])):
        number = candidate["number"]
        labels = _candidate_labels(candidate)
        issues = own.get(number, [])
        tier = 2 if "q2-impact:unclear" in labels else 1
        if not recheck and is_final_labelled(labels):
            port = next(
                (i for i in issues if i.kind == "port" and i.completed), None
            )
            if "q2-impact:gap" not in labels or port is None:
                continue
            if not contains(port):
                messages.append(
                    f"skipped PR {number}: {port.ref} is closed but its fix is "
                    f"not in nightly {nightly_ref}"
                )
                continue
            rechecks[number] = f"rechecking PR {number}: {port.ref} closed as completed"
            tier = 0
        blocker = blocking_issue(issues)
        if blocker is not None:
            messages.append(f"skipped PR {number}: open prerequisite {blocker.ref}")
            continue
        pending = next(
            (
                i
                for i in issues
                if i.kind == "prerequisite" and i.completed and not contains(i)
            ),
            None,
        )
        if pending is not None:
            messages.append(
                f"skipped PR {number}: prerequisite {pending.ref} is closed but "
                f"its fix is not in nightly {nightly_ref}"
            )
            continue
        tiers.append((tier, candidate["mergedAt"], candidate))
    tiers.sort(key=lambda item: (item[0], item[1]))
    return [candidate for _, _, candidate in tiers], messages, rechecks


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


def _new_report(args: Any) -> tuple[Report, str | None]:
    """The new report, and the nightly's publish time (None for a local build)."""
    if bool(args.q2) != bool(args.q2_ref):
        raise ValueError("--q2 and --q2-ref must be given together")
    published_at = None
    if args.q2:
        q2_version = ""
        q2_ref = args.q2_ref
    else:
        release = gh_json(
            [
                "release",
                "view",
                "nightly",
                "--repo",
                "quarto-dev/q2",
                "--json",
                "name,publishedAt",
            ]
        )
        q2_version, q2_ref = parse_nightly(release)
        published_at = release.get("publishedAt")
    report = Report(
        version=1,
        created=datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        q2_version=q2_version,
        q2_ref=q2_ref,
        q2_bin=args.q2,
        strand_source=None,
        rows={},
    )
    return report, published_at


def cli(args: Any) -> int:
    try:
        report, published_at = _new_report(args)
        own = fetch_own_issues()
        if args.backlog:
            since = resolve_since(args.since or "v1.11.6")
            selected, messages, rechecks = plan_backlog(
                backlog_candidates(since),
                own,
                recheck=args.recheck,
                nightly_ref=report.q2_ref,
                contains=lambda issue: fix_in_nightly(
                    issue, report.q2_ref, published_at
                ),
            )
            for message in messages:
                print(message)
            numbers = [candidate["number"] for candidate in selected[: args.limit]]
            for number in numbers:
                if number in rechecks:
                    print(rechecks[number])
        else:
            if args.pr is None:
                raise ValueError("select requires a PR number or --backlog")
            numbers = [args.pr]
            blocker = blocking_issue(own.get(args.pr, []))
            if blocker is not None:
                print(f"PR {args.pr} is blocked by open prerequisite {blocker.ref}")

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
