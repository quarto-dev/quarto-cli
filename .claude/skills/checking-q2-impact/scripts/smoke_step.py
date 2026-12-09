"""Run changed smoke-all documents and derive cautious q2 test verdicts."""

from __future__ import annotations

import posixpath
import tempfile
from collections import defaultdict
from pathlib import Path
from typing import Any, Literal

from parse_call_test import parse_call_test
from q2 import DocUnavailable, ensure_nightly, fetch_doc_dir, run_call_test
from report import Area, DocResult, Row, TestFailure, read_report, write_report

_NATIVE_FORMATS = {"html", "revealjs", "dashboard"}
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


def _covers(area: Area, format_name: str) -> bool:
    if area.formats == "all":
        return True
    if area.formats == "native":
        return format_name in _NATIVE_FORMATS
    if area.formats == "hybrid":
        return format_name not in _NATIVE_FORMATS
    return False


def failure_polarity(f: TestFailure) -> Literal["positive", "negative", "unknown"]:
    lines = f.message.splitlines()
    if any(marker in line for line in lines for marker in _POSITIVE_MARKERS):
        return "positive"
    if any(marker in line for line in lines for marker in _NEGATIVE_MARKERS):
        return "negative"
    return "unknown"


def _positive_detail(f: TestFailure) -> str:
    for line in f.message.splitlines():
        if any(marker in line for marker in _POSITIVE_MARKERS):
            return line.strip()
    return f.message.splitlines()[0].strip()


def smoke_verdict(row: Row) -> tuple[str, list[str], list[str]]:
    reasons = list(row.reasons)
    evidence = list(row.evidence)
    needs_check = [area for area in row.areas if area.status == "needs-check"]
    pending = [area for area in row.areas if area.status == "pending-revendor"]
    has_gap = False
    has_unclear = False

    def add_reason(reason: str) -> None:
        if reason not in reasons:
            reasons.append(reason)

    if row.tests and not row.ci_green:
        has_unclear = True
        add_reason("Quarto 1 CI not green")

    for doc in row.tests:
        if doc.status == "passed":
            if needs_check:
                has_unclear = True
                add_reason("passed; per-assertion output unavailable")
            continue

        for failure in doc.failures:
            # Stale vendored code explains a hybrid-format failure even when a
            # broader needs-check area also covers that format. q2 renders the
            # native formats itself, so vendored code never explains those.
            # A setup failure names no output format and is reported below.
            if failure.stage != "setup" and failure.format not in _NATIVE_FORMATS and any(
                _covers(area, failure.format) for area in pending
            ):
                add_reason(f"expected until re-vendor: {failure.format}")
                continue
            if not any(_covers(area, failure.format) for area in needs_check):
                continue

            prefix = f"{doc.file} {failure.format}"
            if failure.stage in {"render", "setup"} or "Unknown format" in failure.message:
                kind = "unsupported" if (
                    failure.stage == "setup" or "Unknown format" in failure.message
                ) else "render error"
                add_reason(f"{prefix}: {kind}")
                continue

            polarity = failure_polarity(failure)
            if polarity != "positive":
                add_reason(
                    f"{prefix}: negative or unrecognized assertion; agent compares"
                )
                continue

            if row.file_status.get(doc.file) != "added":
                add_reason(
                    f"{doc.file}: modified doc, failing assertion may predate the PR"
                )
            elif row.ci_green:
                has_gap = True
                item = (
                    f"{doc.file} {failure.format} [{failure.kind}]: "
                    f"{_positive_detail(failure)}"
                )
                if item not in evidence:
                    evidence.append(item)

    status = "gap" if has_gap else "unclear" if has_unclear else "needs-check"
    return status, reasons, evidence


def doc_source(row: Row) -> tuple[str, str]:
    return "quarto-dev/quarto-cli", row.merge_commit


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
            for directory, docs in groups.items():
                try:
                    fetch_doc_dir(repo, sha, docs[0], temp)
                except DocUnavailable:
                    for doc in docs:
                        reason = f"{doc}: fixtures unavailable"
                        if reason not in row.reasons:
                            row.reasons.append(reason)
                    continue

                local_dir = Path(temp) / Path(*directory.split("/"))
                output = run_call_test(
                    q2_bin,
                    str(local_dir),
                    [posixpath.basename(doc) for doc in docs],
                )
                row.tests.extend(parse_call_test(output, docs))
        row.tested = True

    write_report(args.report, report)
    print(q2_bin)
    return 0
