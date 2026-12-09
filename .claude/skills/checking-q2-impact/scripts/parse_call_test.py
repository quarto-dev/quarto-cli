"""Parse the human-readable output of ``q2 call test``."""

from __future__ import annotations

import re

from report import DocResult, TestFailure

_ANSI = re.compile(r"\x1b\[[0-?]*[ -/]*[@-~]")
_FAIL_HEADER = re.compile(r"^FAIL:\s*(.+?)\s*$")
_FAILURE = re.compile(r"^\s{2}(\S+) \[(\w+)\]: (.*)$")
_RESULTS = re.compile(r"^Results:\s*(\d+) passed,\s*(\d+) failed,\s*(\d+) skipped$")
_NOISE = ("Discovering imports", "Skipping @preview")


def parse_call_test(stdout: str, files: list[str]) -> list[DocResult]:
    """Return one result per input file, attaching continuation lines to failures."""
    text = _ANSI.sub("", stdout).replace("\r\n", "\n").replace("\r", "\n")
    by_basename = {path.replace("\\", "/").rsplit("/", 1)[-1]: path for path in files}
    by_path = {path.replace("\\", "/"): path for path in files}
    failed: dict[str, DocResult] = {}
    summary: tuple[int, int, int] | None = None
    current: DocResult | None = None
    current_failure: TestFailure | None = None

    for line in text.split("\n"):
        stripped = line.strip()
        if not stripped or stripped.startswith(_NOISE):
            continue

        header = _FAIL_HEADER.match(line)
        if header is not None:
            reported = header.group(1).replace("\\", "/")
            basename = reported.rsplit("/", 1)[-1]
            path = by_path.get(reported) or by_basename.get(basename)
            if path is None:
                current = None
                current_failure = None
                continue
            current = failed.get(path)
            if current is None:
                current = DocResult(file=path, status="failed", failures=[])
                failed[path] = current
            current_failure = None
            continue

        if stripped.startswith("Results:"):
            match = _RESULTS.match(stripped)
            if match is not None:
                summary = tuple(int(value) for value in match.groups())
            current = None
            current_failure = None
            continue

        match = _FAILURE.match(line)
        if match is not None and current is not None:
            kind = match.group(2)
            stage = kind if kind in {"render", "setup"} else "assertion"
            current_failure = TestFailure(
                format=match.group(1),
                kind=kind,
                stage=stage,
                message=match.group(3),
            )
            current.failures.append(current_failure)
            continue

        if current_failure is not None:
            if line[:1].isspace() or "traceback" in stripped.lower():
                current_failure.message += "\n" + stripped

    status = "unreported"
    if summary is not None:
        passed, _, skipped = summary
        if skipped == 0:
            status = "passed"
        elif passed == 0:
            status = "skipped"
        else:
            status = "passed-or-skipped"

    return [
        failed.get(path, DocResult(file=path, status=status, failures=[]))
        for path in files
    ]
