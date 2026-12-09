from __future__ import annotations

import unittest
from pathlib import Path

from parse_call_test import parse_call_test
from report import Area, Row, TestFailure
from smoke_step import doc_source, failure_polarity, smoke_verdict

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
    def test_pending_revendor_failure_is_ignored(self) -> None:
        result = parsed_fixture(
            "call-test-assertions.txt", "callout-numeric-prefix-crossref.qmd"
        )
        row = row_with(
            result,
            [
                area("native"),
                area("hybrid", "pending-revendor", "vendored"),
            ],
        )
        verdict, reasons, evidence = smoke_verdict(row)
        self.assertEqual(verdict, "needs-check")
        self.assertIn("expected until re-vendor: typst", reasons)
        self.assertEqual(evidence, [])

    def test_pending_revendor_failure_is_ignored_beside_an_all_formats_area(
        self,
    ) -> None:
        result = parsed_fixture(
            "call-test-assertions.txt", "callout-numeric-prefix-crossref.qmd"
        )
        row = row_with(
            result,
            [
                area("all"),
                area("hybrid", "pending-revendor", "vendored"),
            ],
        )
        verdict, reasons, evidence = smoke_verdict(row)
        self.assertEqual(verdict, "needs-check")
        self.assertIn("expected until re-vendor: typst", reasons)
        self.assertEqual(evidence, [])

    def test_setup_failure_stays_setup_beside_pending_revendor(self) -> None:
        row = row_with(
            parsed_fixture("call-test-pass-setup.txt", "skip.qmd"),
            [area("all"), area("hybrid", "pending-revendor", "vendored")],
        )
        _, reasons, evidence = smoke_verdict(row)
        self.assertIn("skip.qmd N/A: unsupported", reasons)
        self.assertNotIn("expected until re-vendor: N/A", reasons)
        self.assertEqual(evidence, [])

    def test_positive_added_native_failure_is_gap(self) -> None:
        row = row_with(parsed_fixture("call-test-14755.txt", "14755.qmd"), [area("native")])
        verdict, reasons, evidence = smoke_verdict(row)
        self.assertEqual(verdict, "gap")
        self.assertEqual(len(evidence), 1)
        self.assertIn("14755.qmd html [ensureHtmlElements]", evidence[0])
        self.assertIn("Expected selector to match:", evidence[0])

    def test_positive_modified_doc_needs_agent_comparison(self) -> None:
        row = row_with(
            parsed_fixture("call-test-14755.txt", "14755.qmd"),
            [area("native")],
            status="modified",
        )
        verdict, reasons, _ = smoke_verdict(row)
        self.assertEqual(verdict, "needs-check")
        self.assertTrue(any("may predate the PR" in reason for reason in reasons))

    def test_captured_failure_polarity(self) -> None:
        negative = parsed_fixture("call-test-neg.txt", "neg.qmd")
        self.assertEqual(len(negative.failures), 2)
        self.assertEqual([failure_polarity(f) for f in negative.failures], ["negative", "negative"])
        positive = parsed_fixture("call-test-14755.txt", "14755.qmd")
        self.assertTrue(all(failure_polarity(f) == "positive" for f in positive.failures))
        unknown = TestFailure("html", "other", "assertion", "something failed")
        self.assertEqual(failure_polarity(unknown), "unknown")

    def test_negative_added_native_failure_is_not_gap(self) -> None:
        row = row_with(parsed_fixture("call-test-neg.txt", "neg.qmd"), [area("native")])
        verdict, reasons, evidence = smoke_verdict(row)
        self.assertEqual(verdict, "needs-check")
        self.assertEqual(evidence, [])
        self.assertIn(
            "neg.qmd html: negative or unrecognized assertion; agent compares",
            reasons,
        )

    def test_non_green_ci_precludes_gap(self) -> None:
        row = row_with(
            parsed_fixture("call-test-neg.txt", "neg.qmd"),
            [area("native")],
            ci=False,
        )
        verdict, reasons, _ = smoke_verdict(row)
        self.assertEqual(verdict, "unclear")
        self.assertIn("Quarto 1 CI not green", reasons)

    def test_render_error_gives_no_gap_evidence(self) -> None:
        row = row_with(
            parsed_fixture("call-test-render-error.txt", "callout-typeless.qmd"),
            [area("native")],
        )
        verdict, reasons, evidence = smoke_verdict(row)
        self.assertEqual(verdict, "needs-check")
        self.assertIn("callout-typeless.qmd html: render error", reasons)
        self.assertEqual(evidence, [])

    def test_inline_unknown_format_is_unsupported_not_gap(self) -> None:
        output = (
            "FAIL: unsupported.qmd\n"
            "  latex [render]: Unknown format: latex\n"
            "Results: 0 passed, 1 failed, 0 skipped\n"
        )
        result = parse_call_test(output, ["unsupported.qmd"])[0]
        row = row_with(result, [area("hybrid")])
        verdict, reasons, evidence = smoke_verdict(row)
        self.assertEqual(verdict, "needs-check")
        self.assertIn("unsupported.qmd latex: unsupported", reasons)
        self.assertEqual(evidence, [])

    def test_pass_is_unclear_without_per_assertion_output(self) -> None:
        row = row_with(parsed_fixture("call-test-pass-setup.txt", "pass.qmd"), [area("all")])
        verdict, reasons, _ = smoke_verdict(row)
        self.assertEqual(verdict, "unclear")
        self.assertIn("passed; per-assertion output unavailable", reasons)

    def test_doc_source_uses_merge_commit_not_fork(self) -> None:
        row = row_with(parsed_fixture("call-test-pass-setup.txt", "pass.qmd"), [area("all")])
        row.head_repo = "fork-owner/quarto-cli"
        self.assertEqual(
            doc_source(row), ("quarto-dev/quarto-cli", "0123456789abcdef")
        )


if __name__ == "__main__":
    unittest.main()
