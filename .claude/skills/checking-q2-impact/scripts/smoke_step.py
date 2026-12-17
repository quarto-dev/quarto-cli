"""Run changed smoke-all documents and collect q2 test evidence."""

from __future__ import annotations

import posixpath
import sys
import tempfile
from collections import defaultdict
from dataclasses import replace
from pathlib import Path
from typing import Any, Literal

from call_test_report import (
    detail_line,
    doc_results,
    marker_polarity,
    rollup,
)
from q2 import (
    DocUnavailable,
    Q2WithoutJson,
    archive_doc_dirs,
    ensure_nightly,
    fetch_doc_dir,
    require_json_support,
    run_call_test_json,
)
from report import DocResult, Report, Row, TestFailure, read_report, write_report


def failure_polarity(f: TestFailure) -> Literal["positive", "negative", "unknown"]:
    return marker_polarity(f.message)


def smoke_evidence(row: Row) -> tuple[list[str], list[str]]:
    """Return notes on inconclusive test results, and failure evidence lines."""
    reasons: list[str] = []
    evidence: list[str] = []

    def add_reason(reason: str) -> None:
        if reason not in reasons:
            reasons.append(reason)

    for doc in row.tests:
        summary = f"{doc.file}: {doc.status}"
        if doc.formats:
            formats = ", ".join(
                f"{format} {cls}" for format, cls in doc.formats.items()
            )
            summary += f" ({formats})"
        evidence.append(summary)

        if doc.status == "positive-pass":
            add_reason(
                f"{doc.file}: passed with positive assertions; evidence only, "
                "confirm with a repro"
            )
        elif doc.status == "negative-only":
            add_reason(
                f"{doc.file}: passed; no positive behavioral evidence "
                "(negative, no-content or shouldError assertions only)"
            )
        elif doc.status == "project-warning":
            add_reason(
                f"{doc.file}: failed only on q2's Q-5-53 warning "
                "(_quarto.yml without quarto-required); project setup, not behavior"
            )
        elif doc.status == "skipped":
            reason = next(
                (
                    failure.message
                    for failure in doc.failures
                    if failure.stage == "skipped" and failure.message
                ),
                "",
            )
            add_reason(
                f"{doc.file}: q2 skipped it" + (f": {reason}" if reason else "")
            )
        elif doc.status.startswith("q2-"):
            add_reason(
                f"{doc.file}: q2 reported {doc.status.removeprefix('q2-')} "
                "under its own expect-fail tag"
            )
        elif doc.status == "error":
            add_reason(f"{doc.file}: q2 could not set it up")
        elif doc.status == "unsupported":
            add_reason(
                f"{doc.file}: q2 does not support a format or assertion kind it uses"
            )
        elif doc.status == "unavailable":
            add_reason(f"{doc.file}: fixtures unavailable")
        elif doc.status.startswith("legacy-"):
            add_reason(
                f"{doc.file}: saved from q2 text output "
                f"({doc.status.removeprefix('legacy-')}); select into a new report "
                "for per-assertion results"
            )

        for failure in doc.failures:
            stage = (
                failure_polarity(failure)
                if doc.status == "legacy-failed" and failure.stage == "assertion"
                else failure.stage
            )
            item = (
                f"{doc.file} {failure.format} [{failure.kind}] {stage}: "
                f"{detail_line(failure.message, failure.kind)}"
            )
            if item not in evidence:
                evidence.append(item)

    return reasons, evidence


def _doc_queue_group(doc: DocResult) -> int:
    if doc.status == "legacy-failed":
        polarities = {failure_polarity(failure) for failure in doc.failures}
        if "positive" in polarities:
            return 0
        if "unknown" in polarities:
            return 1
        return 2
    groups = {
        "positive-fail": 0,
        "unknown-fail": 1,
        "render-failed": 1,
        "q2-failed": 1,
        "q2-expected-failure": 1,
        "negative-fail": 2,
        "unsupported": 3,
        "error": 3,
        "skipped": 3,
        "unavailable": 3,
        "legacy-passed": 3,
        "legacy-passed-or-skipped": 3,
        "legacy-unreported": 3,
        "legacy-skipped": 3,
        "positive-pass": 4,
        "negative-only": 4,
        "project-warning": 5,
    }
    return groups[doc.status]


# Mirrors q2's FormatIdentifier::is_native(); every other format is hybrid.
NATIVE_FORMATS = {"html", "revealjs", "dashboard"}


def _covers(area_formats: str, format: str) -> bool:
    if area_formats == "all":
        return True
    if area_formats == "none":
        return False
    return (format in NATIVE_FORMATS) == (area_formats == "native")


def _row_doc_group(row: Row, doc: DocResult) -> int | None:
    """Queue group of a doc counting only formats the row's open areas cover."""
    if not doc.formats:
        return _doc_queue_group(doc)
    open_areas = [a.formats for a in row.areas if a.status == "needs-check"]
    classes = [
        cls
        for format, cls in doc.formats.items()
        if any(_covers(formats, format) for formats in open_areas)
    ]
    if not classes:
        return None
    return _doc_queue_group(replace(doc, status=rollup(classes)))


def agent_queue(report: Report) -> list[int]:
    def priority(row: Row) -> tuple[int, bool, str, int]:
        groups = [_row_doc_group(row, doc) for doc in row.tests]
        group = min((g for g in groups if g is not None), default=3)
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
    build = report.q2_version or f"build {report.q2_ref}"
    q2_bin = report.q2_bin or ensure_nightly(report.q2_version, args.cache_dir or "")
    rows = [
        row
        for row in report.rows.values()
        if row.smoke_docs and any(area.status == "needs-check" for area in row.areas)
    ]
    if rows:
        try:
            require_json_support(q2_bin, build)
        except Q2WithoutJson as error:
            print(error, file=sys.stderr)
            return 1

    for row in rows:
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
                basenames = [posixpath.basename(doc) for doc in available]
                data = run_call_test_json(
                    q2_bin,
                    str(local_dir),
                    basenames,
                    str(Path(temp) / "call-test.json"),
                    build,
                )
                row.tests.extend(doc_results(data, dict(zip(basenames, available, strict=True))))
        finish_tested_row(row)

    write_report(args.report, report)
    print(q2_bin)
    queue = ", ".join(str(number) for number in agent_queue(report))
    print(f"Agent queue: {queue}")
    return 0
