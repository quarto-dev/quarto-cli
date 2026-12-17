from __future__ import annotations

import contextlib
import io
import json
import os
import tempfile
import unittest
from dataclasses import replace
from pathlib import Path
from types import SimpleNamespace

from call_test_report import doc_results
from report import Area, DocResult, Report, Row, TestFailure, read_report, write_report
from smoke_step import (
    agent_queue,
    cli,
    doc_source,
    failure_polarity,
    finish_tested_row,
    smoke_evidence,
)

FIXTURES = Path(__file__).parent / "fixtures"


def load_fixture(name: str) -> dict:
    return json.loads((FIXTURES / name).read_text(encoding="utf-8"))


def json_result(fixture: str, file: str) -> DocResult:
    return doc_results(load_fixture(fixture), {file: file})[0]


def json_results(fixture: str) -> list[DocResult]:
    report = load_fixture(fixture)
    files = {item["path"]: item["path"] for item in report["files"]}
    return doc_results(report, files)


def area(formats: str, status: str = "needs-check", q2: str = "rust") -> Area:
    return Area(
        area=formats,
        paths=["src/example"],
        q2=q2,
        formats=formats,
        status=status,
        reason="test",
    )


def row_with(result, areas: list[Area], *, status: str = "added", ci: bool = True) -> Row:
    return Row(
        number=1,
        title="Example",
        state="MERGED",
        merged_at="2026-12-09T00:00:00Z",
        merged_by="maintainer",
        merge_commit="0123456789abcdef",
        head_sha="abcdef0123456789",
        head_repo="quarto-dev/quarto-cli",
        labels=[],
        files=[result.file],
        file_status={result.file: status},
        linked_issues=[],
        ci_green=ci,
        areas=areas,
        smoke_docs=[result.file],
        tests=[result],
    )


def report_with(rows: list[Row], q2_bin: str | None = None) -> Report:
    return Report(
        version=1,
        created="2026-12-09T00:00:00Z",
        q2_version="nightly",
        q2_ref="0123456789abcdef",
        q2_bin=q2_bin,
        strand_source=None,
        rows={str(row.number): row for row in rows},
    )


def old_q2(directory: Path) -> str:
    if os.name == "nt":
        path = directory / "q2.cmd"
        path.write_text(
            "@echo off\n"
            "echo Error: Usage: quarto call test ^<file1.qmd^> [file2.qmd ...]\n"
            "exit /b 1\n",
            encoding="utf-8",
        )
    else:
        path = directory / "q2"
        path.write_text(
            "#!/bin/sh\n"
            "echo 'Error: Usage: quarto call test <file1.qmd> [file2.qmd ...]'\n"
            "exit 1\n",
            encoding="utf-8",
        )
        path.chmod(0o755)
    return str(path)


class TestStepTests(unittest.TestCase):
    def test_pending_revendor_failure_is_evidence(self) -> None:
        result = json_result("call-test-json-synthetic.json", "positive-fail.qmd")
        row = row_with(result, [area("hybrid", "pending-revendor", "vendored")])
        _, evidence = smoke_evidence(row)
        self.assertEqual(
            evidence,
            [
                "positive-fail.qmd: positive-fail (html positive-fail)",
                "positive-fail.qmd html [ensureHtmlElements] positive: "
                "Expected selector to match: div.not-there",
            ],
        )

    def test_unsupported_assertion_is_evidence(self) -> None:
        result = json_result("call-test-json-synthetic.json", "unsupported.qmd")
        row = row_with(
            result,
            [area("all"), area("hybrid", "pending-revendor", "vendored")],
        )
        reasons, evidence = smoke_evidence(row)
        self.assertEqual(
            evidence,
            [
                "unsupported.qmd: unsupported (docx unsupported)",
                "unsupported.qmd docx [ensureDocxXpath] unsupported: "
                "assertion kind 'ensureDocxXpath' is not implemented in q2",
            ],
        )
        self.assertIn(
            "unsupported.qmd: q2 does not support a format or assertion kind it uses",
            reasons,
        )

    def test_positive_added_native_failure_is_evidence(self) -> None:
        result = json_result("call-test-json-synthetic.json", "positive-fail.qmd")
        row = row_with(result, [area("native")])
        _, evidence = smoke_evidence(row)
        self.assertEqual(
            evidence,
            [
                "positive-fail.qmd: positive-fail (html positive-fail)",
                "positive-fail.qmd html [ensureHtmlElements] positive: "
                "Expected selector to match: div.not-there",
            ],
        )

    def test_positive_modified_doc_failure_is_evidence(self) -> None:
        result = json_result("call-test-json-synthetic.json", "positive-fail.qmd")
        row = row_with(result, [area("native")], status="modified")
        _, evidence = smoke_evidence(row)
        self.assertEqual(len(evidence), 2)
        self.assertIn("[ensureHtmlElements] positive:", evidence[1])

    def test_captured_failure_polarity(self) -> None:
        negative = json_result("call-test-json-synthetic.json", "mixed-fail.qmd")
        positive = json_result("call-test-json-synthetic.json", "positive-fail.qmd")
        self.assertEqual([failure.stage for failure in negative.failures], ["negative"])
        self.assertEqual([failure.stage for failure in positive.failures], ["positive"])

        legacy = DocResult(
            "legacy.qmd",
            "legacy-failed",
            [
                TestFailure(
                    failure.format,
                    failure.kind,
                    "assertion",
                    failure.message,
                )
                for failure in [negative.failures[0], positive.failures[0]]
            ],
        )
        self.assertEqual(
            [failure_polarity(failure) for failure in legacy.failures],
            ["negative", "positive"],
        )
        unknown = TestFailure("html", "other", "assertion", "something failed")
        self.assertEqual(failure_polarity(unknown), "unknown")

    def test_negative_added_native_failures_are_evidence(self) -> None:
        result = json_result("call-test-json-synthetic.json", "mixed-fail.qmd")
        row = row_with(result, [area("native")])
        _, evidence = smoke_evidence(row)
        self.assertEqual(len(evidence), 2)
        self.assertIn("] negative: Illegal pattern found: Hello", evidence[1])

    def test_legacy_assertion_evidence_uses_marker_polarity(self) -> None:
        captured = json_result("call-test-json-synthetic.json", "positive-fail.qmd")
        failure = captured.failures[0]
        legacy = DocResult(
            "legacy.qmd",
            "legacy-failed",
            [TestFailure(failure.format, failure.kind, "assertion", failure.message)],
        )
        _, evidence = smoke_evidence(row_with(legacy, [area("native")]))
        self.assertEqual(
            evidence[1],
            "legacy.qmd html [ensureHtmlElements] positive: "
            "Expected selector to match: div.not-there",
        )

    def test_ci_greenness_does_not_change_evidence(self) -> None:
        result = json_result("call-test-json-synthetic.json", "mixed-fail.qmd")
        green = row_with(result, [area("native")])
        not_green = replace(green, ci_green=False)
        self.assertEqual(smoke_evidence(green), smoke_evidence(not_green))

    def test_every_render_error_is_evidence(self) -> None:
        result = json_result(
            "call-test-json-callout-typeless.json", "callout-typeless.qmd"
        )
        row = row_with(result, [area("native")])
        _, evidence = smoke_evidence(row)
        self.assertEqual(len(evidence), 5)
        self.assertEqual(
            evidence[0],
            "callout-typeless.qmd: render-failed (html render-failed, "
            "latex render-failed, docx render-failed, typst render-failed)",
        )
        self.assertEqual(
            [item.split()[1] for item in evidence[1:]],
            ["html", "latex", "docx", "typst"],
        )
        self.assertTrue(all("[render] render:" in item for item in evidence[1:]))

    def test_unknown_format_is_unsupported_evidence(self) -> None:
        result = json_result("call-test-json-unknown-format.json", "12649.qmd")
        row = row_with(result, [area("hybrid")])
        reasons, evidence = smoke_evidence(row)
        self.assertEqual(
            evidence,
            [
                "12649.qmd: unsupported (html positive-pass, jats unsupported)",
                "12649.qmd jats [render] unsupported: Unknown format: jats",
            ],
        )
        self.assertIn(
            "12649.qmd: q2 does not support a format or assertion kind it uses",
            reasons,
        )

    def test_negative_only_reason_replaces_missing_per_assertion_output(self) -> None:
        result = json_result("call-test-json-15430.json", "issue-15430.qmd")
        reasons, evidence = smoke_evidence(row_with(result, [area("all")]))
        self.assertIn(
            "issue-15430.qmd: passed; no positive behavioral evidence "
            "(negative, no-content or shouldError assertions only)",
            reasons,
        )
        self.assertNotIn(
            "issue-15430.qmd: passed; per-assertion output unavailable", reasons
        )
        self.assertEqual(
            evidence, ["issue-15430.qmd: negative-only (html negative-only)"]
        )

    def test_project_warning_reason_and_evidence(self) -> None:
        result = json_result(
            "call-test-json-project-implicit.json", "post-preview.qmd"
        )
        reasons, evidence = smoke_evidence(row_with(result, [area("all")]))
        self.assertIn(
            "post-preview.qmd: failed only on q2's Q-5-53 warning "
            "(_quarto.yml without quarto-required); project setup, not behavior",
            reasons,
        )
        self.assertEqual(evidence[0], "post-preview.qmd: project-warning (html project-warning)")
        self.assertIn("[noErrorsOrWarnings] project-warning: [WARN]", evidence[1])
        self.assertIn("Q-5-53", evidence[1])

    def test_skipped_reason_includes_q2_reason(self) -> None:
        result = json_result("call-test-json-synthetic.json", "skipped.qmd")
        reasons, _ = smoke_evidence(row_with(result, [area("all")]))
        self.assertIn("skipped.qmd: q2 skipped it: tests.run.ci is false", reasons)

    def test_other_inconclusive_statuses_get_reasons(self) -> None:
        expected = {
            "positive-pass": (
                "doc.qmd: passed with positive assertions; evidence only, "
                "confirm with a repro"
            ),
            "skipped": "doc.qmd: q2 skipped it",
            "q2-failed": "doc.qmd: failed under q2's own expect-fail tag",
            "q2-expected-failure": (
                "doc.qmd: expected-failure under q2's own expect-fail tag"
            ),
            "error": "doc.qmd: q2 could not set it up",
            "unavailable": "doc.qmd: fixtures unavailable",
            "legacy-passed": (
                "doc.qmd: saved from q2 text output (passed); select into a new "
                "report for per-assertion results"
            ),
            "legacy-failed": (
                "doc.qmd: saved from q2 text output (failed); select into a new "
                "report for per-assertion results"
            ),
            "legacy-skipped": (
                "doc.qmd: saved from q2 text output (skipped); select into a new "
                "report for per-assertion results"
            ),
            "legacy-passed-or-skipped": (
                "doc.qmd: saved from q2 text output (passed-or-skipped); select "
                "into a new report for per-assertion results"
            ),
            "legacy-unreported": (
                "doc.qmd: saved from q2 text output (unreported); select into a "
                "new report for per-assertion results"
            ),
        }
        for status, reason in expected.items():
            with self.subTest(status=status):
                result = DocResult("doc.qmd", status, [])
                reasons, evidence = smoke_evidence(row_with(result, [area("all")]))
                self.assertIn(reason, reasons)
                self.assertEqual(evidence, [f"doc.qmd: {status}"])

    def test_agent_queue_prioritizes_failures_then_oldest_rows(self) -> None:
        positive = DocResult(
            "positive.qmd",
            "legacy-failed",
            [
                TestFailure(
                    "html",
                    "ensureHtmlElements",
                    "assertion",
                    "Expected selector to match: .callout",
                )
            ],
        )
        unknown = DocResult(
            "unknown.qmd",
            "legacy-failed",
            [TestFailure("html", "other", "assertion", "something failed")],
        )
        no_failures = DocResult("pass.qmd", "legacy-passed", [])
        rows = [
            replace(
                row_with(no_failures, [area("all")]),
                number=1,
                merged_at="2026-01-01T00:00:00Z",
            ),
            replace(
                row_with(unknown, [area("all")]),
                number=2,
                merged_at="2026-03-01T00:00:00Z",
            ),
            replace(
                row_with(positive, [area("all")]),
                number=3,
                merged_at="2026-04-01T00:00:00Z",
            ),
            replace(
                row_with(positive, [area("all")]),
                number=4,
                merged_at="2026-02-01T00:00:00Z",
            ),
        ]
        self.assertEqual(agent_queue(report_with(rows)), [4, 3, 2, 1])

    def test_agent_queue_covers_all_status_groups(self) -> None:
        positive_legacy = DocResult(
            "positive-legacy.qmd",
            "legacy-failed",
            [TestFailure("html", "check", "assertion", "Expected selector to match: x")],
        )
        unknown_legacy = DocResult(
            "unknown-legacy.qmd",
            "legacy-failed",
            [TestFailure("html", "check", "assertion", "something failed")],
        )
        negative_legacy = DocResult(
            "negative-legacy.qmd",
            "legacy-failed",
            [TestFailure("html", "check", "assertion", "Illegal pattern found: x")],
        )
        other_legacy = DocResult("other-legacy.qmd", "legacy-failed", [])
        grouped = [
            ["positive-fail", positive_legacy],
            [
                "unknown-fail",
                "render-failed",
                "q2-failed",
                "q2-expected-failure",
                unknown_legacy,
            ],
            ["negative-fail", negative_legacy, other_legacy],
            [
                "unsupported",
                "error",
                "skipped",
                "unavailable",
                "legacy-passed",
                "legacy-passed-or-skipped",
                "legacy-unreported",
                "legacy-skipped",
                None,
            ],
            ["positive-pass", "negative-only"],
            ["project-warning"],
        ]
        rows: list[Row] = []
        expected: list[int] = []
        # Later groups get smaller PR numbers, so merging two adjacent groups
        # would reorder the queue instead of hiding behind the number tie-break.
        for group_index, group in enumerate(grouped):
            for item_index, item in enumerate(group):
                number = 100 * (len(grouped) - group_index) + item_index
                expected.append(number)
                if item is None:
                    result = DocResult("no-docs.qmd", "negative-only", [])
                    row = replace(
                        row_with(result, [area("all")]),
                        number=number,
                        smoke_docs=[],
                        tests=[],
                    )
                else:
                    result = (
                        item
                        if isinstance(item, DocResult)
                        else DocResult(f"{item}.qmd", item, [])
                    )
                    row = replace(row_with(result, [area("all")]), number=number)
                rows.append(row)
        self.assertEqual(agent_queue(report_with(list(reversed(rows)))), expected)

    def test_agent_queue_ranks_row_by_formats_its_open_areas_cover(self) -> None:
        doc = DocResult(
            "mixed.qmd",
            "positive-fail",
            [TestFailure("typst", "ensureTypstFileRegexMatches", "assertion", "x")],
            {"html": "positive-pass", "typst": "positive-fail"},
        )
        native = replace(row_with(doc, [area("native")]), number=1)
        hybrid = replace(row_with(doc, [area("hybrid")]), number=2)
        everything = replace(row_with(doc, [area("all")]), number=3)
        no_docs = replace(row_with(doc, [area("none")]), number=4)
        closed_all = replace(
            row_with(doc, [area("native"), area("all", status="pending-revendor")]),
            number=5,
        )
        report = report_with([native, hybrid, everything, no_docs, closed_all])
        # native covers only html (group 4); hybrid and all see the typst failure (group 0);
        # "none" covers no format, so the doc contributes nothing (default group 3);
        # an area that is no longer open covers nothing.
        self.assertEqual(agent_queue(report), [2, 3, 4, 1, 5])

    def test_agent_queue_takes_earliest_group_of_covered_formats(self) -> None:
        doc = DocResult(
            "mixed.qmd",
            "negative-fail",
            [],
            {"html": "negative-fail", "typst": "q2-expected-failure"},
        )
        mixed = replace(row_with(doc, [area("all")]), number=1, merged_at="2026-12-10T00:00:00Z")
        negative = DocResult("neg.qmd", "negative-fail", [], {"html": "negative-fail"})
        older = replace(row_with(negative, [area("all")]), number=2)
        # q2-expected-failure is queue group 1, ahead of negative-fail in group 2.
        self.assertEqual(agent_queue(report_with([older, mixed])), [1, 2])

    def test_agent_queue_orders_no_docs_negative_only_then_project_warning(self) -> None:
        warning = json_result(
            "call-test-json-project-implicit.json", "post-preview.qmd"
        )
        negative = json_result("call-test-json-15430.json", "issue-15430.qmd")
        rows = [
            replace(row_with(warning, [area("all")]), number=1),
            replace(row_with(negative, [area("all")]), number=2),
            replace(
                row_with(negative, [area("all")]),
                number=3,
                smoke_docs=[],
                tests=[],
            ),
        ]
        self.assertEqual(agent_queue(report_with(rows)), [3, 2, 1])

    def test_doc_source_uses_merge_commit_not_fork(self) -> None:
        result = json_result("call-test-json-15430.json", "issue-15430.qmd")
        row = row_with(result, [area("all")])
        row.head_repo = "fork-owner/quarto-cli"
        self.assertEqual(
            doc_source(row), ("quarto-dev/quarto-cli", "0123456789abcdef")
        )

    def test_finished_row_reasons_survive_report_round_trip(self) -> None:
        doc = "tests/docs/smoke-all/a.qmd"
        row = row_with(DocResult(doc, "unavailable", []), [area("all")])
        old_reason = (
            f"{doc}: passed; no positive behavioral evidence "
            "(negative, no-content or shouldError assertions only)"
        )
        row.reasons = [old_reason]
        report = report_with([row], q2_bin="q2")

        finish_tested_row(row)
        with tempfile.TemporaryDirectory() as temp:
            path = str(Path(temp) / "report.json")
            write_report(path, report)
            saved = read_report(path).rows["1"]

        self.assertTrue(saved.tested)
        self.assertIn(f"{doc}: fixtures unavailable", saved.reasons)
        self.assertNotIn(old_reason, saved.reasons)

    def test_finish_tested_row_never_changes_area_statuses(self) -> None:
        for fixture in sorted(FIXTURES.glob("call-test-json-*.json")):
            for result in json_results(fixture.name):
                with self.subTest(fixture=fixture.name, doc=result.file):
                    row = row_with(
                        result,
                        [area("all"), area("hybrid", "pending-revendor", "vendored")],
                    )
                    before = [item.status for item in row.areas]
                    finish_tested_row(row)
                    self.assertEqual([item.status for item in row.areas], before)
                    self.assertIsInstance(row.reasons, list)

    def test_cli_stops_on_old_binary_without_writing_report(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            q2_bin = old_q2(root)
            result = DocResult("doc.qmd", "unavailable", [])
            row = row_with(result, [area("all")])
            report = report_with([row], q2_bin=q2_bin)
            report.q2_version = "2.0.51-nightly.20261209"
            path = root / "report.json"
            write_report(str(path), report)
            before = path.read_bytes()
            args = SimpleNamespace(report=str(path), cache_dir=None)
            stderr = io.StringIO()

            with contextlib.redirect_stderr(stderr):
                status = cli(args)

            self.assertEqual(status, 1)
            self.assertEqual(path.read_bytes(), before)
            self.assertEqual(
                stderr.getvalue().strip(),
                "q2 2.0.51-nightly.20261209 has no 'call test --json'; "
                "run select with a new --report path to pin the current nightly, "
                "then recheck each agent verdict from the old report on that build "
                "before entering it with set-verdict.",
            )

    def test_cli_old_binary_without_smoke_docs_still_prints_queue(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            row = replace(
                row_with(DocResult("doc.qmd", "unavailable", []), [area("all")]),
                smoke_docs=[],
                tests=[],
            )
            report = report_with([row], q2_bin=old_q2(root))
            path = root / "report.json"
            write_report(str(path), report)
            args = SimpleNamespace(report=str(path), cache_dir=None)
            stdout = io.StringIO()

            with contextlib.redirect_stdout(stdout):
                status = cli(args)

            self.assertEqual(status, 0)
            self.assertIn("Agent queue: 1", stdout.getvalue())


if __name__ == "__main__":
    unittest.main()
