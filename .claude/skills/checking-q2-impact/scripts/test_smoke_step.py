from __future__ import annotations

import contextlib
import io
import tempfile
import unittest
from dataclasses import replace
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from parse_call_test import parse_call_test
from q2 import DocUnavailable
from report import Area, DocResult, Report, Row, TestFailure, read_report, write_report
from smoke_step import agent_queue, cli, doc_source, failure_polarity, smoke_evidence

FIXTURES = Path(__file__).parent / "fixtures"


def parsed_fixture(name: str, file: str):
    return parse_call_test((FIXTURES / name).read_text(encoding="utf-8"), [file])[0]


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


class TestStepTests(unittest.TestCase):
    def test_pending_revendor_hybrid_failure_is_evidence(self) -> None:
        result = parsed_fixture(
            "call-test-assertions.txt", "callout-numeric-prefix-crossref.qmd"
        )
        row = row_with(result, [area("hybrid", "pending-revendor", "vendored")])
        _, evidence = smoke_evidence(row)
        self.assertEqual(
            evidence,
            [
                "callout-numeric-prefix-crossref.qmd typst "
                "[ensureTypstFileRegexMatches] positive: 1 regex mismatch(es) in "
                "<dir>\\callout-numeric-prefix-crossref.typ:"
            ],
        )

    def test_setup_failure_is_unsupported_evidence(self) -> None:
        row = row_with(
            parsed_fixture("call-test-pass-setup.txt", "skip.qmd"),
            [area("all"), area("hybrid", "pending-revendor", "vendored")],
        )
        _, evidence = smoke_evidence(row)
        self.assertEqual(
            evidence,
            ["skip.qmd N/A [setup] unsupported: parsing test spec for format 'html'"],
        )

    def test_positive_added_native_failure_is_evidence(self) -> None:
        row = row_with(parsed_fixture("call-test-14755.txt", "14755.qmd"), [area("native")])
        _, evidence = smoke_evidence(row)
        self.assertEqual(
            evidence,
            [
                "14755.qmd html [ensureHtmlElements] positive: "
                "2 HTML element check(s) failed in <dir>\\14755.html:"
            ],
        )

    def test_positive_modified_doc_failure_is_evidence(self) -> None:
        row = row_with(
            parsed_fixture("call-test-14755.txt", "14755.qmd"),
            [area("native")],
            status="modified",
        )
        _, evidence = smoke_evidence(row)
        self.assertEqual(len(evidence), 1)
        self.assertIn("[ensureHtmlElements] positive:", evidence[0])

    def test_captured_failure_polarity(self) -> None:
        negative = parsed_fixture("call-test-neg.txt", "neg.qmd")
        self.assertEqual(len(negative.failures), 2)
        self.assertEqual([failure_polarity(f) for f in negative.failures], ["negative", "negative"])
        positive = parsed_fixture("call-test-14755.txt", "14755.qmd")
        self.assertTrue(all(failure_polarity(f) == "positive" for f in positive.failures))
        unknown = TestFailure("html", "other", "assertion", "something failed")
        self.assertEqual(failure_polarity(unknown), "unknown")

    def test_negative_added_native_failures_are_evidence(self) -> None:
        row = row_with(parsed_fixture("call-test-neg.txt", "neg.qmd"), [area("native")])
        _, evidence = smoke_evidence(row)
        self.assertEqual(len(evidence), 2)
        self.assertTrue(all("] negative:" in item for item in evidence))

    def test_ci_greenness_does_not_change_evidence(self) -> None:
        green = row_with(parsed_fixture("call-test-neg.txt", "neg.qmd"), [area("native")])
        not_green = replace(green, ci_green=False)
        self.assertEqual(smoke_evidence(green), smoke_evidence(not_green))

    def test_every_render_error_is_evidence(self) -> None:
        row = row_with(
            parsed_fixture("call-test-render-error.txt", "callout-typeless.qmd"),
            [area("native")],
        )
        _, evidence = smoke_evidence(row)
        self.assertEqual(len(evidence), 4)
        self.assertEqual(
            [item.split()[1] for item in evidence], ["html", "latex", "docx", "typst"]
        )
        self.assertTrue(all("[render] render error:" in item for item in evidence))

    def test_inline_unknown_format_is_unsupported_evidence(self) -> None:
        output = (
            "FAIL: unsupported.qmd\n"
            "  latex [render]: Unknown format: latex\n"
            "Results: 0 passed, 1 failed, 0 skipped\n"
        )
        result = parse_call_test(output, ["unsupported.qmd"])[0]
        row = row_with(result, [area("hybrid")])
        _, evidence = smoke_evidence(row)
        self.assertEqual(
            evidence,
            ["unsupported.qmd latex [render] unsupported: Unknown format: latex"],
        )

    def test_pass_reason_notes_missing_per_assertion_output(self) -> None:
        row = row_with(parsed_fixture("call-test-pass-setup.txt", "pass.qmd"), [area("all")])
        reasons, evidence = smoke_evidence(row)
        self.assertIn("pass.qmd: passed; per-assertion output unavailable", reasons)
        self.assertEqual(evidence, [])

    def test_docs_without_assertions_get_a_reason(self) -> None:
        expected = {
            "skipped": "doc.qmd: q2 skipped it",
            "passed-or-skipped": (
                "doc.qmd: q2 passed or skipped it; text output does not say which"
            ),
            "unreported": "doc.qmd: q2 reported no result for it",
            "unavailable": "doc.qmd: fixtures unavailable",
        }
        for status, reason in expected.items():
            with self.subTest(status=status):
                result = DocResult("doc.qmd", status, [])
                reasons, _ = smoke_evidence(row_with(result, [area("all")]))
                self.assertIn(reason, reasons)

    def test_agent_queue_prioritizes_failures_then_oldest_rows(self) -> None:
        positive = DocResult(
            "positive.qmd",
            "failed",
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
            "failed",
            [TestFailure("html", "other", "assertion", "something failed")],
        )
        no_failures = DocResult("pass.qmd", "passed", [])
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
        report = Report(
            version=1,
            created="2026-12-09T00:00:00Z",
            q2_version="nightly",
            q2_ref="0123456789abcdef",
            q2_bin=None,
            strand_source=None,
            rows={str(row.number): row for row in rows},
        )
        self.assertEqual(agent_queue(report), [4, 3, 2, 1])

    def test_doc_source_uses_merge_commit_not_fork(self) -> None:
        row = row_with(parsed_fixture("call-test-pass-setup.txt", "pass.qmd"), [area("all")])
        row.head_repo = "fork-owner/quarto-cli"
        self.assertEqual(
            doc_source(row), ("quarto-dev/quarto-cli", "0123456789abcdef")
        )

    def test_cli_rebuilds_reasons_from_new_results(self) -> None:
        doc = "tests/docs/smoke-all/a.qmd"
        row = row_with(DocResult(doc, "passed", []), [area("all")])
        row.reasons = [f"{doc}: passed; per-assertion output unavailable"]
        report = Report(
            version=1,
            created="2026-12-09T00:00:00Z",
            q2_version="nightly",
            q2_ref="0123456789abcdef",
            q2_bin="q2",
            strand_source=None,
            rows={"1": row},
        )

        def unavailable(*_args: object) -> None:
            raise DocUnavailable(doc)

        with tempfile.TemporaryDirectory() as temp:
            path = str(Path(temp) / "report.json")
            write_report(path, report)
            with mock.patch("smoke_step.fetch_doc_dir", unavailable), \
                    contextlib.redirect_stdout(io.StringIO()):
                cli(SimpleNamespace(report=path, cache_dir=None))
            reasons = read_report(path).rows["1"].reasons

        self.assertIn(f"{doc}: fixtures unavailable", reasons)
        self.assertNotIn(f"{doc}: passed; per-assertion output unavailable", reasons)


if __name__ == "__main__":
    unittest.main()
