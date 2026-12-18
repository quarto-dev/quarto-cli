"""Read q2 call-test JSON into per-document evidence classes."""

from __future__ import annotations

import re
from collections.abc import Iterable
from typing import Literal

from report import DocResult, TestFailure

_PROJECT_WARNING_CODES = ("Q-5-53",)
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
_RENDER_FAILURES = {"render", "render-project", "tex-gate"}
ROLLUP_ORDER = [
    "positive-fail",
    "unknown-fail",
    "render-failed",
    "negative-fail",
    "q2-failed",
    "q2-expected-failure",
    "unsupported",
    "positive-pass",
    "negative-only",
    "skipped",
    "project-warning",
]


def rollup(classes: Iterable[str]) -> str:
    """The highest-priority class in ROLLUP_ORDER; negative-only when none match."""
    present = set(classes)
    return next((item for item in ROLLUP_ORDER if item in present), "negative-only")


def _clean_line(line: str) -> str:
    line = line.strip()
    return line[2:].lstrip() if line.startswith("- ") else line


def _is_warning_line(line: str) -> bool:
    return line.startswith("[WARN]") or line.startswith("[ERROR]")


def _warning_code(line: str) -> str | None:
    match = re.search(r"\[(Q-\d+-\d+)\]", line)
    return match.group(1) if match else None


def marker_polarity(message: str) -> Literal["positive", "negative", "unknown"]:
    if any(marker in message for marker in _POSITIVE_MARKERS):
        return "positive"
    if any(marker in message for marker in _NEGATIVE_MARKERS):
        return "negative"
    return "unknown"


def _is_unknown_format(failure: dict) -> bool:
    return failure.get("kind") == "render" and (
        failure.get("message") or ""
    ).startswith("Unknown format:")


def assertion_polarity(
    a: dict,
) -> Literal["positive", "negative", "unknown", "project-warning"]:
    if a.get("kind") == "noErrorsOrWarnings" and a.get("status") == "failed":
        warning_lines = [
            _clean_line(line)
            for line in (a.get("message") or "").splitlines()
            if _is_warning_line(_clean_line(line))
        ]
        if warning_lines and all(
            _warning_code(line) in _PROJECT_WARNING_CODES for line in warning_lines
        ):
            return "project-warning"

    positive = a.get("positive", 0)
    negative = a.get("negative", 0)
    if positive > 0 and negative == 0:
        return "positive"
    if positive == 0 and negative > 0:
        return "negative"
    if positive > 0 and negative > 0:
        return marker_polarity(a.get("message") or "")
    return "unknown"


def classify_spec(spec: dict) -> str:
    failures = spec.get("failures", [])
    assertions = spec.get("assertions", [])
    if spec.get("status") == "skipped" or (
        spec.get("render") is None
        and spec.get("reason") is not None
        and not failures
    ):
        return "skipped"
    if spec.get("status") == "expected-failure" or any(
        failure.get("kind") == "expect-fail" for failure in failures
    ):
        return f"q2-{spec['status']}"
    # q2 turns an expected failure into `failed` when the spec also has an
    # unsupported assertion kind; the expect-fail reason survives.
    if (
        spec.get("status") == "failed"
        and spec.get("reason") is not None
        and spec.get("render") is not None
    ):
        return "q2-expected-failure"
    if any(
        failure.get("kind") in _RENDER_FAILURES and not _is_unknown_format(failure)
        for failure in failures
    ):
        return "render-failed"

    failed = [item for item in assertions if item.get("status") == "failed"]
    polarities = [assertion_polarity(item) for item in failed]
    if "positive" in polarities:
        return "positive-fail"
    if "unknown" in polarities:
        return "unknown-fail"
    if "negative" in polarities:
        return "negative-fail"
    if any(_is_unknown_format(failure) for failure in failures) or any(
        item.get("status") == "unsupported" for item in assertions
    ):
        return "unsupported"
    if failed and all(polarity == "project-warning" for polarity in polarities):
        return "project-warning"
    if any(
        item.get("status") == "passed"
        and not item.get("implicit", False)
        and item.get("kind") != "shouldError"
        and item.get("positive", 0) > 0
        for item in assertions
    ):
        return "positive-pass"
    return "negative-only"


def detail_line(message: str, kind: str = "") -> str:
    lines = [_clean_line(line) for line in message.splitlines()]
    warning_lines = [line for line in lines if _is_warning_line(line)]
    if kind == "printsMessage" and lines:
        # The first line names the expected message; captured messages follow.
        return lines[0]
    if kind == "noErrorsOrWarnings":
        for line in warning_lines:
            if _warning_code(line) not in _PROJECT_WARNING_CODES:
                return line
        if warning_lines:
            return warning_lines[0]
    for line in lines:
        if (
            any(marker in line for marker in _POSITIVE_MARKERS)
            or any(marker in line for marker in _NEGATIVE_MARKERS)
            or _is_warning_line(line)
        ):
            return line
    return lines[0] if lines else ""


def _spec_result(spec: dict) -> tuple[str, list[TestFailure]]:
    spec_class = classify_spec(spec)
    format = spec["format"]
    details: list[TestFailure] = []
    for failure in spec.get("failures", []):
        kind = failure["kind"]
        message = failure.get("message") or ""
        if kind in _RENDER_FAILURES:
            stage = "unsupported" if _is_unknown_format(failure) else "render"
        else:
            stage = kind
        details.append(TestFailure(format, kind, stage, message))

    for item in spec.get("assertions", []):
        status = item.get("status")
        if status == "failed":
            stage = assertion_polarity(item)
        elif status == "unsupported":
            stage = "unsupported"
        else:
            continue
        details.append(
            TestFailure(
                format,
                item["kind"],
                stage,
                item.get("message") or "",
            )
        )

    reason = spec.get("reason")
    if reason is not None and spec_class == "skipped":
        details.append(TestFailure(format, "skipped", "skipped", reason))
    elif reason is not None and spec_class.startswith("q2-"):
        details.append(TestFailure(format, "q2-status", "q2-status", reason))
    return spec_class, details


def doc_results(report: dict, files: dict[str, str]) -> list[DocResult]:
    if report.get("version") != 1:
        raise RuntimeError(
            f"unsupported q2 JSON report version {report.get('version')!r}; expected 1"
        )

    report_files = report.get("files", [])
    results: list[DocResult] = []
    for path, doc in files.items():
        file = next((item for item in report_files if item.get("path") == path), None)
        if file is None:
            raise RuntimeError(f"q2 JSON report has no result for {path}")

        failures: list[TestFailure] = []
        file_status = file.get("status")
        reason = file.get("reason")
        if file_status in {"skipped", "error"} and reason is not None:
            failures.append(TestFailure("N/A", file_status, file_status, reason))

        formats: dict[str, str] = {}
        for spec in file.get("specs", []):
            spec_class, details = _spec_result(spec)
            formats[spec["format"]] = spec_class
            failures.extend(details)

        if file_status == "error":
            status = "error"
        elif file_status == "skipped" and not formats:
            status = "skipped"
        else:
            status = rollup(formats.values())
        results.append(DocResult(doc, status, failures, formats))
    return results
