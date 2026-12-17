"""Plan and optionally apply q2 impact labels and q2 issue writes."""

from __future__ import annotations

import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

from dedupe import dedupe_queries, search_snapshot
from gh import GhError, gh_json, gh_text
from report import Report, Row, read_report, write_report
from verdict import combine, resolve_areas

CLI_REPO = "quarto-dev/quarto-cli"
Q2_REPO = "quarto-dev/q2"


@dataclass
class Write:
    kind: str
    repo: str
    target: int | None = None
    body: str | None = None
    title: str | None = None
    labels: list[str] = field(default_factory=list)


@dataclass
class Candidate:
    ref: str
    title: str
    state: str


def _local_path_pattern(local: str) -> re.Pattern[str] | None:
    """Match the absolute folder `local` and the rest of the path after it.

    None for a filesystem root, which identifies no one."""
    parts = [part for part in re.split(r"[\\/]+", local) if part]
    if not parts or (len(parts) == 1 and re.fullmatch(r"[A-Za-z]:", parts[0])):
        return None
    leading = r"[\\/]" if local[:1] in {"/", "\\"} else ""
    return re.compile(
        r"(?<![\w.~-])"
        + leading
        + r"[\\/]+".join(re.escape(part) for part in parts)
        + r"(?![\w~-]|\.(?=\S))((?:[\\/][^\s'\"`)]*)?)",
        re.IGNORECASE,
    )


def hide_local_paths(text: str, folders: list[tuple[str, str]]) -> str:
    """Replace each (folder, placeholder) in text, longest folder first, so a
    home inside temp, or temp inside home, gets its own placeholder."""
    for local, placeholder in sorted(folders, key=lambda item: -len(item[0])):
        pattern = _local_path_pattern(local)
        if pattern is not None:
            text = pattern.sub(
                lambda match: placeholder + match.group(1).replace("\\", "/"), text
            )
    return text


def _hide_local_paths(text: str) -> str:
    return hide_local_paths(
        text, [(tempfile.gettempdir(), "[tmp]"), (str(Path.home()), "[home]")]
    )


ISSUE_SECTIONS = [
    ("Expected behavior", r"Expected behavior"),
    ("Reproduce", r"Reproduce"),
    ("Where in q2", r"Where in q2"),
    ("Test in Quarto 1", r"Tests? in Quarto 1"),
]


def issue_body_path(report_path: str, number: int) -> Path:
    """The agent-written q2 issue body for a PR, beside the report."""
    return Path(report_path).parent / "issue-body" / f"{number}.md"


def _issue_body(row: Row, text: str | None, q2_ref: str) -> str:
    """Check the agent-written body against the layout in agent-step.md, then
    append the PR marker."""
    where = f"issue-body/{row.number}.md"
    if not text or not text.strip():
        raise ValueError(
            f"PR {row.number}: write the q2 issue body to {where} beside the report "
            "(see agent-step.md)"
        )
    body = text.replace("\r\n", "\n").strip()
    problems = []
    opening = body.split("\n\n", 1)[0]
    if not re.search(rf"{re.escape(CLI_REPO)}#{row.number}(?!\d)", opening):
        problems.append(f"the opening paragraph must cite {CLI_REPO}#{row.number}")
    outside_fences = re.sub(r"^(```+|~~~+).*?^\1\s*$", "", body, flags=re.M | re.S)
    for name, pattern in ISSUE_SECTIONS:
        if not re.search(rf"^## {pattern}\s*$", outside_fences, re.MULTILINE):
            problems.append(f"missing section: ## {name}")
    if q2_ref not in body:
        problems.append(f"cite the pinned q2 ref {q2_ref} (see Where in q2)")
    cited = re.findall(rf"{re.escape(CLI_REPO)}@([0-9a-f]{{7,40}})", body)
    if not any(row.merge_commit.startswith(sha) for sha in cited):
        problems.append(
            f"cite Quarto 1 by the PR's merge commit {CLI_REPO}@{row.merge_commit[:9]}, "
            "not the build tip"
        )
    short = sorted(set(re.findall(r"(?<![\w/.-])quarto-cli#\d+", body)))
    if short:
        problems.append(
            f"write {', '.join(short)} as {CLI_REPO}#N: a short ref does not "
            "link from q2"
        )
    if problems:
        raise ValueError(f"PR {row.number}: {where}: " + "; ".join(problems))
    return _hide_local_paths(f"{body}\n\n<!-- quarto-cli-pr: {row.number} -->")


def _needs_q2_issue(row: Row) -> bool:
    return row.verdict == "gap" or (
        row.verdict == "unclear" and row.prerequisite is not None
    )


def issue_kind(row: Row) -> str:
    """The kind of q2 issue the row's verdict plans: prerequisite or port."""
    if row.verdict == "unclear" and row.prerequisite is not None:
        return "prerequisite"
    return "port"


def _issue_prefix(row: Row) -> str:
    if issue_kind(row) == "prerequisite":
        return "Prerequisite for Quarto 1 port: "
    return "Port from Quarto 1: "


def _issue_title(row: Row) -> str:
    return _hide_local_paths(
        _issue_prefix(row)
        + (row.prerequisite if row.verdict == "unclear" else row.title)
    )


def _conditional_draft(
    row: Row, issue_body: str | None, q2_ref: str
) -> Write | None:
    """The issue the row would file if the user rejects its dedupe candidates.
    A missing or invalid body only warns: the row files nothing today."""
    if issue_body is None:
        print(
            f"warning: PR {row.number} has no issue-body/{row.number}.md, so the "
            "dry run shows no draft to review before rejecting its candidates",
            file=sys.stderr,
        )
        return None
    try:
        body = _issue_body(row, issue_body, q2_ref)
    except ValueError as error:
        print(f"warning: no draft to review for PR {row.number}: {error}", file=sys.stderr)
        return None
    return Write(
        kind="issue-draft",
        repo=Q2_REPO,
        title=_issue_title(row),
        body=(
            "Conditional draft: file only if you reject "
            + ", ".join(row.existing)
            + ".\n\n"
            + body
        ),
    )


def saved_issue(row: Row) -> str | None:
    """The issue already filed for this row, if it is of the kind now planned."""
    if row.q2_issue and row.q2_issue_kind == issue_kind(row):
        return row.q2_issue
    return None


def is_own_issue(row: Row, title: str, body: str) -> bool:
    """An issue this skill filed for the row's planned kind: gap and
    prerequisite issues carry the same PR marker, so the title tells them apart."""
    marker = f"<!-- quarto-cli-pr: {row.number} -->"
    return marker in body and title.startswith(_issue_prefix(row))


def plan_writes(
    row: Row,
    *,
    q2_gap_label: str,
    q2_label_exists: bool,
    missing_labels: list[str],
    file_anyway: bool = False,
    own_issue: str | None = None,
    issue_body: str | None = None,
    q2_ref: str = "",
) -> list[Write]:
    """Build an ordered, idempotent write plan for one report row."""
    if row.verdict is None:
        raise ValueError(f"PR {row.number} has no verdict")

    writes = [
        Write(kind="label-create", repo=CLI_REPO, labels=[label])
        for label in missing_labels
    ]
    own_issue = own_issue or saved_issue(row)
    should_file = (
        _needs_q2_issue(row)
        and own_issue is None
        and (not row.existing or file_anyway)
    )

    if row.verdict == "gap":
        row.action = "file-q2-issue" if should_file else "link-existing"
    elif row.verdict == "unclear" and row.prerequisite is not None:
        row.action = "file-prerequisite" if should_file else "link-existing"
    elif row.verdict == "pending-revendor":
        row.action = "wait-revendor"
    elif row.verdict == "unclear":
        row.action = "agent"
    else:
        row.action = "none"

    if should_file:
        if not q2_label_exists:
            print(
                f"warning: q2 label {q2_gap_label!r} does not exist; "
                "the issue will be created without it",
                file=sys.stderr,
            )
        writes.append(
            Write(
                kind="issue-create",
                repo=Q2_REPO,
                title=_issue_title(row),
                body=_issue_body(row, issue_body, q2_ref),
                labels=[q2_gap_label] if q2_label_exists else [],
            )
        )

    elif _needs_q2_issue(row) and own_issue is None:
        draft = _conditional_draft(row, issue_body, q2_ref)
        if draft is not None:
            writes.append(draft)

    final_label = f"q2-impact:{row.verdict}"
    writes.append(
        Write(
            kind="label-add",
            repo=CLI_REPO,
            target=row.number,
            labels=[final_label],
        )
    )
    writes.extend(
        Write(
            kind="label-remove",
            repo=CLI_REPO,
            target=row.number,
            labels=[label],
        )
        for label in row.labels
        if label.startswith("q2-impact:") and label != final_label
    )
    return writes


def closed_issue_warning(
    row: Row, state: str, state_reason: str | None
) -> str | None:
    """Warn when the row links its own q2 issue but q2 has closed it: the
    verdict still needs it, and --file-anyway never refiles over it."""
    own = saved_issue(row)
    if row.action != "link-existing" or own is None or state != "CLOSED":
        return None
    reason = (state_reason or "").replace("_", " ").lower()
    closed = f"closed ({reason})" if reason else "closed"
    return (
        f"warning: {own} is {closed} but the verdict is still {row.verdict}; "
        "ask the user whether to reopen it"
    )


def _issue_state(ref: str) -> tuple[str, str | None]:
    number = ref.rsplit("#", 1)[1]
    detail = gh_json(
        ["issue", "view", number, "--repo", Q2_REPO, "--json", "state,stateReason"]
    )
    return detail["state"], detail.get("stateReason")


class Deduper:
    def __init__(self, report: Report, q2_checkout: str | None) -> None:
        self.q2_ref = report.q2_ref
        self.q2_checkout = q2_checkout
        self.report = report
        self.snapshot: str | None = None

    def _issues(self, row: Row) -> tuple[dict[int, Candidate], str | None]:
        found: dict[int, Candidate] = {}
        own_issue: str | None = None
        for query in dedupe_queries(row):
            hits = gh_json(
                [
                    "search",
                    "issues",
                    "--repo",
                    Q2_REPO,
                    query,
                    "--json",
                    "number,url",
                ]
            )
            for hit in hits:
                number = hit["number"]
                if number in found:
                    continue
                detail = gh_json(
                    [
                        "issue",
                        "view",
                        str(number),
                        "--repo",
                        Q2_REPO,
                        "--json",
                        "title,state,body",
                    ]
                )
                ref = f"{Q2_REPO}#{number}"
                found[number] = Candidate(ref, detail["title"], detail["state"])
                if is_own_issue(row, detail["title"], detail.get("body") or ""):
                    own_issue = ref
        return found, own_issue

    def _snapshot_text(self) -> str:
        if self.snapshot is None:
            self.snapshot = gh_text(
                [
                    "api",
                    "-H",
                    "Accept: application/vnd.github.raw+json",
                    f"repos/{Q2_REPO}/contents/.braid/snapshot.jsonl?ref={self.q2_ref}",
                ]
            )
        return self.snapshot

    def _strands(self, row: Row) -> list[Candidate]:
        queries = dedupe_queries(row)
        if self.q2_checkout:
            self.report.strand_source = "braid"
            found: dict[str, Candidate] = {}
            for query in queries:
                result = subprocess.run(
                    ["braid", "search", query, "--json"],
                    cwd=self.q2_checkout,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                    encoding="utf-8",
                    check=False,
                )
                if result.returncode != 0:
                    raise RuntimeError(result.stderr.strip() or "braid search failed")
                for item in json.loads(result.stdout):
                    found[item["id"]] = Candidate(
                        f"strand:{item['id']}", item["title"], item["status"]
                    )
            return list(found.values())

        self.report.strand_source = "snapshot"
        text = self._snapshot_text()
        ids = set(search_snapshot(text, queries))
        candidates = []
        for line in text.splitlines():
            if not line.strip():
                continue
            item = json.loads(line)
            if item["id"] in ids:
                candidates.append(
                    Candidate(
                        f"strand:{item['id']}", item["title"], item["status"]
                    )
                )
        return candidates

    def run(self, row: Row) -> tuple[str | None, list[Candidate]]:
        saved, existing = known_issues(row)
        if saved:
            row.existing = existing
            return saved, []

        issues, own_issue = self._issues(row)
        strands = self._strands(row)
        candidates = [*issues.values(), *strands]
        for candidate in candidates:
            if candidate.ref not in existing:
                existing.append(candidate.ref)
        if own_issue and own_issue not in existing:
            existing.insert(0, own_issue)
        row.existing = existing
        if own_issue:
            row.q2_issue = own_issue
            row.q2_issue_kind = issue_kind(row)
        return own_issue, candidates


def plan_digest(row: Row, writes: list[Write]) -> str:
    """Fingerprint what the user approves in a dry run: every write, with the
    issue title and body, and the dedupe candidates."""
    payload = {
        "writes": [asdict(write) for write in writes],
        "candidates": sorted(row.existing),
    }
    text = json.dumps(payload, sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def unapproved_rows(rows: list[Row], digests: dict[int, str]) -> list[int]:
    """PRs whose plan differs from the last dry run, or that never had one."""
    return [row.number for row in rows if row.plan_digest != digests[row.number]]


def known_issues(row: Row) -> tuple[str | None, list[str]]:
    """The saved issue when it matches the planned kind, and the row's candidate
    refs. A saved issue of the other kind stays a candidate, since search may not
    index a just-created issue yet."""
    existing = list(row.existing)
    saved = saved_issue(row)
    if row.q2_issue and row.q2_issue not in existing:
        if saved:
            existing.insert(0, saved)
        else:
            existing.append(row.q2_issue)
    return saved, existing


def consume_approval(report_path: str, report: Report) -> None:
    """Clear and save the approved digests before the first write, so a retry
    after a partial apply needs a new dry run even if its plan looks the same."""
    for row in report.rows.values():
        row.plan_digest = None
    write_report(report_path, report)


def _all_labels(repo: str) -> list[dict[str, Any]]:
    return gh_json(
        ["label", "list", "--repo", repo, "--limit", "1000", "--json", "name"]
    )


def _draft_path(report_path: str, number: int) -> Path:
    return Path(report_path).parent / "drafts" / f"q2-issue-{number}.md"


def _write_draft(report_path: str, row: Row, writes: list[Write]) -> Path | None:
    issue = next(
        (
            write
            for write in writes
            if write.kind in {"issue-create", "issue-draft"}
        ),
        None,
    )
    if issue is None:
        return None
    path = _draft_path(report_path, row.number)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text((issue.body or "") + "\n", encoding="utf-8", newline="\n")
    return path


def _print_write(write: Write) -> None:
    labels = ",".join(write.labels)
    target = f" #{write.target}" if write.target is not None else ""
    title = f" {write.title}" if write.title else ""
    print(f"  {write.kind} {write.repo}{target} {labels}{title}".rstrip())


def _execute(write: Write) -> None:
    if write.kind == "label-create":
        gh_text(["label", "create", write.labels[0], "--repo", write.repo])
        return None
    if write.kind == "issue-draft":
        return None
    if write.kind == "issue-create":
        raise RuntimeError("issue writes require a row-specific body file")
    if write.kind in {"label-add", "label-remove"}:
        flag = "--add-label" if write.kind == "label-add" else "--remove-label"
        gh_text(
            [
                "pr",
                "edit",
                str(write.target),
                "--repo",
                write.repo,
                flag,
                write.labels[0],
            ]
        )
        return None
    raise ValueError(f"unknown write kind: {write.kind}")


def _set_verdict(args: Any) -> int:
    report = read_report(args.report)
    try:
        row = report.rows[str(args.pr)]
        resolve_areas(
            row, args.status, args.area, args.evidence, args.prerequisite
        )
        row.verdict, row.reasons = combine(row)
    except (KeyError, ValueError) as error:
        if isinstance(error, KeyError):
            error = ValueError(f"PR {args.pr} is not in the report")
        print(str(error), file=sys.stderr)
        return 2
    write_report(args.report, report)
    print(args.report)
    return 0


def require_steps(row: Row) -> None:
    """Refuse a row that skipped classify, or test when test applies to it."""
    if not row.areas:
        raise ValueError(f"PR {row.number} has no areas; run classify first")
    if (
        row.smoke_docs
        and any(area.status == "needs-check" for area in row.areas)
        and not (row.tested or row.tests)
    ):
        raise ValueError(f"PR {row.number}: run test first")


def _record(args: Any) -> int:
    report = read_report(args.report)
    try:
        for row in report.rows.values():
            require_steps(row)
            row.verdict, row.reasons = combine(row)

        with Path(__file__).with_name("config.json").open(encoding="utf-8") as stream:
            q2_gap_label = json.load(stream)["q2GapLabel"]

        checkout = args.q2_checkout or os.environ.get("Q2_CHECKOUT")
        deduper = Deduper(report, checkout)
        available = {item["name"] for item in _all_labels(CLI_REPO)}
        q2_labels = (
            {item["name"] for item in _all_labels(Q2_REPO)}
            if any(_needs_q2_issue(row) for row in report.rows.values())
            else set()
        )
        q2_label_exists = q2_gap_label in q2_labels
        file_anyway = set(args.file_anyway)
        planned: list[tuple[Row, list[Write], list[Candidate]]] = []
        warnings: dict[int, str] = {}

        for row in report.rows.values():
            own_issue: str | None = None
            candidates: list[Candidate] = []
            issue_body: str | None = None
            if _needs_q2_issue(row):
                own_issue, candidates = deduper.run(row)
                body_path = issue_body_path(args.report, row.number)
                if body_path.is_file():
                    issue_body = body_path.read_text(encoding="utf-8")
            final_label = f"q2-impact:{row.verdict}"
            missing = [final_label] if final_label not in available else []
            available.add(final_label)
            writes = plan_writes(
                row,
                q2_gap_label=q2_gap_label,
                q2_label_exists=q2_label_exists,
                missing_labels=missing,
                file_anyway=row.number in file_anyway,
                own_issue=own_issue,
                issue_body=issue_body,
                q2_ref=report.q2_ref,
            )
            own_ref = saved_issue(row)
            if own_ref and row.action == "link-existing":
                warning = closed_issue_warning(row, *_issue_state(own_ref))
                if warning:
                    warnings[row.number] = warning
            planned.append((row, writes, candidates))
    except (GhError, RuntimeError, ValueError) as error:
        print(str(error), file=sys.stderr)
        return 2 if isinstance(error, ValueError) else 1

    digests = {row.number: plan_digest(row, writes) for row, writes, _ in planned}
    if args.apply:
        changed = unapproved_rows([row for row, _, _ in planned], digests)
        if changed:
            numbers = ", ".join(f"#{number}" for number in changed)
            print(
                f"The plan for PR {numbers} differs from the last dry run of this "
                "report. Rerun record without --apply, get the user's approval "
                "for that plan, then apply with the same options.",
                file=sys.stderr,
            )
            return 2
    else:
        for row, _, _ in planned:
            row.plan_digest = digests[row.number]

    drafts = {
        row.number: _write_draft(args.report, row, writes)
        for row, writes, _ in planned
    }
    write_report(args.report, report)
    for row, writes, candidates in planned:
        draft = drafts[row.number]
        print(f"PR #{row.number}: {row.verdict} ({row.action})")
        if row.number in warnings:
            print(f"  {warnings[row.number]}")
        for candidate in candidates:
            print(f"  candidate: {candidate.ref} [{candidate.state}] {candidate.title}")
        for candidate_ref in row.existing:
            if candidate_ref not in {candidate.ref for candidate in candidates}:
                print(f"  candidate: {candidate_ref}")
        for write in writes:
            _print_write(write)
        if draft:
            print(f"  draft: {draft}")

    if not args.apply:
        return 0

    consume_approval(args.report, report)
    try:
        for row, writes, _ in planned:
            draft = drafts[row.number]
            for write in writes:
                if write.kind == "issue-create":
                    if draft is None:
                        raise RuntimeError("q2 issue draft is missing")
                    command = [
                        "issue",
                        "create",
                        "--repo",
                        write.repo,
                        "--title",
                        write.title or "",
                        "--body-file",
                        str(draft),
                    ]
                    for label in write.labels:
                        command.extend(["--label", label])
                    output = gh_text(command).strip()
                    match = re.search(r"/issues/(\d+)", output)
                    row.q2_issue = (
                        f"{Q2_REPO}#{match.group(1)}" if match else output
                    )
                    row.q2_issue_kind = issue_kind(row)
                    write_report(args.report, report)
                    continue

                _execute(write)
                if write.kind == "label-add":
                    if write.labels[0] not in row.labels:
                        row.labels.append(write.labels[0])
                elif write.kind == "label-remove":
                    row.labels = [
                        label for label in row.labels if label != write.labels[0]
                    ]
            write_report(args.report, report)
    except (GhError, RuntimeError, ValueError) as error:
        print(str(error), file=sys.stderr)
        return 1
    return 0


def cli(args: Any) -> int:
    if args.command == "set-verdict":
        return _set_verdict(args)
    return _record(args)
