"""Run changed smoke-all documents and collect q2 test evidence."""

from __future__ import annotations

import posixpath
import tempfile
from collections import defaultdict
from pathlib import Path
from typing import Any, Literal

from parse_call_test import parse_call_test
from q2 import (
    DocUnavailable,
    archive_doc_dirs,
    ensure_nightly,
    fetch_doc_dir,
    run_call_test,
)
from report import DocResult, Report, Row, TestFailure, read_report, write_report

_POSITIVE_MARKERS = (
    "Required pattern not found:",
    "Expected selector to match:",
    "Position assertion failed",
)
_NEGATIVE_MARKERS = (
    "Illegal pattern found:",
    "Expected selector NOT to match:",
    "Negative assertion failed",
)


def failure_polarity(f: TestFailure) -> Literal["positive", "negative", "unknown"]:
    lines = f.message.splitlines()
    if any(marker in line for line in lines for marker in _POSITIVE_MARKERS):
        return "positive"
    if any(marker in line for line in lines for marker in _NEGATIVE_MARKERS):
        return "negative"
    return "unknown"


def _first_detail(f: TestFailure) -> str:
    lines = f.message.splitlines()
    return lines[0].strip() if lines else ""


def smoke_evidence(row: Row) -> tuple[list[str], list[str]]:
    """Return notes on inconclusive test results, and failure evidence lines."""
    reasons: list[str] = []
    evidence: list[str] = []

    def add_reason(reason: str) -> None:
        if reason not in reasons:
            reasons.append(reason)

    for doc in row.tests:
        if doc.status == "passed":
            add_reason(f"{doc.file}: passed; per-assertion output unavailable")
        elif doc.status == "unavailable":
            add_reason(f"{doc.file}: fixtures unavailable")
        elif doc.status == "skipped":
            add_reason(f"{doc.file}: q2 skipped it")
        elif doc.status == "passed-or-skipped":
            add_reason(f"{doc.file}: q2 passed or skipped it; text output does not say which")
        elif doc.status == "unreported":
            add_reason(f"{doc.file}: q2 reported no result for it")

        for failure in doc.failures:
            if (
                failure.stage in {"render", "setup"}
                or "Unknown format" in failure.message
            ):
                category = "unsupported" if (
                    failure.stage == "setup" or "Unknown format" in failure.message
                ) else "render error"
            else:
                category = failure_polarity(failure)
            item = (
                f"{doc.file} {failure.format} [{failure.kind}] {category}: "
                f"{_first_detail(failure)}"
            )
            if item not in evidence:
                evidence.append(item)

    return reasons, evidence


def agent_queue(report: Report) -> list[int]:
    def priority(row: Row) -> tuple[int, bool, str, int]:
        polarities = {
            failure_polarity(failure)
            for doc in row.tests
            for failure in doc.failures
        }
        if "positive" in polarities:
            group = 0
        elif "unknown" in polarities:
            group = 1
        else:
            group = 2
        return group, row.merged_at is None, row.merged_at or "", row.number

    rows = [
        row
        for row in report.rows.values()
        if any(area.status == "needs-check" for area in row.areas)
    ]
    return [row.number for row in sorted(rows, key=priority)]


def doc_source(row: Row) -> tuple[str, str]:
    return "quarto-dev/quarto-cli", row.merge_commit


def finish_tested_row(row: Row) -> None:
    """Mark the row tested and rebuild its reasons from the new results."""
    from verdict import combine  # verdict imports this module

    row.tested = True
    _, row.reasons = combine(row)


def cli(args: Any) -> int:
    report = read_report(args.report)
    q2_bin = report.q2_bin or ensure_nightly(report.q2_version, args.cache_dir or "")

    for row in report.rows.values():
        if not row.smoke_docs or not any(
            area.status == "needs-check" for area in row.areas
        ):
            continue

        row.tests = []
        groups: dict[str, list[str]] = defaultdict(list)
        for doc in row.smoke_docs:
            groups[posixpath.dirname(doc)].append(doc)

        with tempfile.TemporaryDirectory(prefix=f"q2-impact-pr-{row.number}-") as temp:
            repo, sha = doc_source(row)
            local = archive_doc_dirs(sha, row.smoke_docs, temp)
            fetched: set[str] = set()
            for directory, docs in groups.items():
                if not local:
                    try:
                        fetch_doc_dir(repo, sha, docs[0], temp, fetched)
                    except DocUnavailable:
                        row.tests.extend(DocResult(doc, "unavailable", []) for doc in docs)
                        continue

                available = []
                for doc in docs:
                    if (Path(temp) / doc).is_file():
                        available.append(doc)
                    else:
                        row.tests.append(DocResult(doc, "unavailable", []))
                if not available:
                    continue
                local_dir = Path(temp) / Path(*directory.split("/"))
                output = run_call_test(
                    q2_bin,
                    str(local_dir),
                    [posixpath.basename(doc) for doc in available],
                )
                row.tests.extend(parse_call_test(output, available))
        finish_tested_row(row)

    write_report(args.report, report)
    print(q2_bin)
    queue = ", ".join(str(number) for number in agent_queue(report))
    print(f"Agent queue: {queue}")
    return 0
