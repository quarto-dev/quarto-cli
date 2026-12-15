from __future__ import annotations

import unittest
from pathlib import Path

from parse_call_test import parse_call_test

FIXTURES = Path(__file__).parent / "fixtures"


def fixture(name: str) -> str:
    return (FIXTURES / name).read_text(encoding="utf-8")


class ParseCallTestTests(unittest.TestCase):
    def test_render_errors_and_stack_traces(self) -> None:
        results = parse_call_test(
            fixture("call-test-render-error.txt"), ["callout-typeless.qmd"]
        )
        self.assertEqual(len(results), 1)
        result = results[0]
        self.assertEqual(result.status, "failed")
        self.assertEqual(len(result.failures), 4)
        by_format = {failure.format: failure for failure in result.failures}
        self.assertEqual(set(by_format), {"html", "latex", "docx", "typst"})
        self.assertTrue(all(f.stage == "render" for f in result.failures))
        self.assertIn("stack traceback", by_format["html"].message)
        self.assertIn("in function 'Pandoc'", by_format["html"].message)
        self.assertIn("<dir>", by_format["html"].message)

    def test_inline_unknown_format_is_a_render_failure(self) -> None:
        output = (
            "FAIL: unsupported.qmd\n"
            "  latex [render]: Unknown format: latex\n"
            "Results: 0 passed, 1 failed, 0 skipped\n"
        )
        results = parse_call_test(output, ["unsupported.qmd"])
        self.assertEqual(len(results), 1)
        self.assertEqual(results[0].status, "failed")
        self.assertEqual(len(results[0].failures), 1)
        failure = results[0].failures[0]
        self.assertEqual(failure.format, "latex")
        self.assertEqual(failure.kind, "render")
        self.assertEqual(failure.stage, "render")
        self.assertEqual(failure.message, "Unknown format: latex")

    def test_assertion_failures(self) -> None:
        files = [
            "callout-numeric-prefix-crossref.qmd",
            "callout-quoted-title-crossref.qmd",
            "callout-untitled-appearance.qmd",
        ]
        results = parse_call_test(fixture("call-test-assertions.txt"), files)
        self.assertEqual([result.file for result in results], files)
        self.assertTrue(all(result.status == "failed" for result in results))
        numeric = results[0]
        self.assertEqual(len(numeric.failures), 1)
        failure = numeric.failures[0]
        self.assertEqual(failure.format, "typst")
        self.assertEqual(failure.kind, "ensureTypstFileRegexMatches")
        self.assertEqual(failure.stage, "assertion")
        self.assertIn("Required pattern not found:", failure.message)
        self.assertNotIn("Discovering imports", failure.message)
        self.assertNotIn("Skipping @preview", failure.message)

    def test_pass_and_setup_failure(self) -> None:
        results = parse_call_test(
            fixture("call-test-pass-setup.txt"), ["pass.qmd", "skip.qmd"]
        )
        self.assertEqual(results[0].status, "passed")
        self.assertEqual(results[0].failures, [])
        self.assertEqual(results[1].status, "failed")
        self.assertEqual(len(results[1].failures), 1)
        failure = results[1].failures[0]
        self.assertEqual(failure.format, "N/A")
        self.assertEqual(failure.kind, "setup")
        self.assertEqual(failure.stage, "setup")

    def test_mixed_passed_and_skipped_docs_are_ambiguous(self) -> None:
        results = parse_call_test(
            fixture("call-test-skipped.txt"), ["pass.qmd", "skipped.qmd"]
        )
        self.assertEqual(
            [result.status for result in results],
            ["passed-or-skipped", "passed-or-skipped"],
        )
        self.assertTrue(all(result.failures == [] for result in results))

    def test_missing_results_marks_non_failed_docs_unreported(self) -> None:
        output = "\n".join(
            line
            for line in fixture("call-test-14755.txt").splitlines()
            if not line.startswith("Results:")
        )
        results = parse_call_test(
            output, ["14755.qmd", "pass.qmd", "skipped.qmd"]
        )
        self.assertEqual(
            [result.status for result in results],
            ["failed", "unreported", "unreported"],
        )

    def test_ansi_and_crlf_do_not_change_results(self) -> None:
        original = fixture("call-test-render-error.txt")
        decorated = "\r\n".join(
            f"\x1b[31m{line}\x1b[0m" for line in original.splitlines()
        )
        files = ["callout-typeless.qmd"]
        self.assertEqual(
            parse_call_test(decorated, files), parse_call_test(original, files)
        )

    def test_repository_paths_are_restored_from_basenames(self) -> None:
        path = "tests/docs/smoke-all/2026/12/07/callout-typeless.qmd"
        result = parse_call_test(fixture("call-test-render-error.txt"), [path])
        self.assertEqual(result[0].file, path)
        self.assertEqual(result[0].status, "failed")


if __name__ == "__main__":
    unittest.main()
