from __future__ import annotations

import copy
import json
import unittest
from pathlib import Path

from call_test_report import assertion_polarity, detail_line, doc_results
from report import DocResult

FIXTURES = Path(__file__).parent / "fixtures"
SYNTHETIC_DOCS = [
    "positive-fail.qmd",
    "mixed-fail.qmd",
    "unsupported.qmd",
    "skipped.qmd",
    "skipped-unsupported.qmd",
    "pass-and-unsupported.qmd",
]


def load_fixture(name: str) -> dict:
    return json.loads((FIXTURES / name).read_text(encoding="utf-8"))


def read_result(fixture: str, doc: str) -> DocResult:
    report = load_fixture(fixture)
    return doc_results(report, {doc: f"tests/docs/smoke-all/{doc}"})[0]


def synthetic_results() -> dict[str, DocResult]:
    report = load_fixture("call-test-json-synthetic.json")
    files = {doc: f"tests/docs/smoke-all/{doc}" for doc in SYNTHETIC_DOCS}
    return dict(zip(files, doc_results(report, files), strict=True))


def fixture_spec(fixture: str, doc: str, format: str) -> dict:
    report = load_fixture(fixture)
    file = next(item for item in report["files"] if item["path"] == doc)
    return copy.deepcopy(
        next(spec for spec in file["specs"] if spec["format"] == format)
    )


def composed_report(specs: list[dict], status: str = "failed") -> dict:
    return {
        "version": 1,
        "files": [
            {
                "path": "composed.qmd",
                "status": status,
                "reason": None,
                "specs": specs,
            }
        ],
    }


def composed_result(specs: list[dict], status: str = "failed") -> DocResult:
    return doc_results(composed_report(specs, status), {"composed.qmd": "composed.qmd"})[0]


def assertion(
    kind: str = "ensureHtmlElements",
    status: str = "failed",
    positive: int = 0,
    negative: int = 0,
    implicit: bool = False,
    message: str | None = None,
) -> dict:
    return {
        "kind": kind,
        "status": status,
        "positive": positive,
        "negative": negative,
        "implicit": implicit,
        "message": message,
    }


class CallTestReportTests(unittest.TestCase):
    def test_15430_is_negative_only(self) -> None:
        result = read_result("call-test-json-15430.json", "issue-15430.qmd")

        self.assertEqual(result.formats, {"html": "negative-only"})
        self.assertEqual(result.status, "negative-only")
        self.assertEqual(result.failures, [])

    def test_render_failure_outranks_not_run_positive_assertions(self) -> None:
        result = read_result(
            "call-test-json-callout-typeless.json", "callout-typeless.qmd"
        )

        self.assertEqual(
            result.formats,
            {
                "html": "render-failed",
                "latex": "render-failed",
                "docx": "render-failed",
                "typst": "render-failed",
            },
        )
        self.assertEqual(result.status, "render-failed")
        self.assertEqual(len(result.failures), 4)
        self.assertEqual({failure.stage for failure in result.failures}, {"render"})
        self.assertNotEqual(result.formats["typst"], "positive-fail")

    def test_project_implicit_warning(self) -> None:
        result = read_result(
            "call-test-json-project-implicit.json", "post-preview.qmd"
        )

        self.assertEqual(result.formats, {"html": "project-warning"})
        self.assertEqual(result.status, "project-warning")
        self.assertEqual(len(result.failures), 1)
        failure = result.failures[0]
        self.assertEqual(failure.stage, "project-warning")
        self.assertEqual(failure.kind, "noErrorsOrWarnings")
        self.assertTrue(
            detail_line(failure.message, failure.kind).startswith(
                "[WARN] Warning [Q-5-53]:"
            )
        )

    def test_positive_failure_outranks_q2_warning_in_one_format(self) -> None:
        result = read_result(
            "call-test-json-q2-warning.json", "mermaid-gfm-default.qmd"
        )

        self.assertEqual(result.formats, {"gfm": "positive-fail"})
        self.assertEqual(result.status, "positive-fail")
        self.assertEqual(len(result.failures), 2)
        positive, unknown = result.failures
        self.assertEqual((positive.stage, positive.kind), ("positive", "ensureFileRegexMatches"))
        self.assertIn(
            "Required pattern not found:", detail_line(positive.message, positive.kind)
        )
        self.assertEqual((unknown.stage, unknown.kind), ("unknown", "noErrorsOrWarnings"))
        self.assertIn("Q-2-58", detail_line(unknown.message, unknown.kind))

    def test_q2_only_warning_is_unknown_failure(self) -> None:
        result = read_result("call-test-json-q2-only-warning.json", "14159.qmd")

        self.assertEqual(result.formats, {"html": "unknown-fail"})
        self.assertEqual(result.status, "unknown-fail")
        self.assertEqual(len(result.failures), 1)
        failure = result.failures[0]
        self.assertEqual((failure.stage, failure.kind), ("unknown", "noErrorsOrWarnings"))
        self.assertIn("Q-2-9", detail_line(failure.message, failure.kind))

    def test_unknown_format_is_unsupported_not_render_failed(self) -> None:
        result = read_result("call-test-json-unknown-format.json", "12649.qmd")

        self.assertEqual(result.formats["jats"], "unsupported")
        self.assertEqual(result.status, "unsupported")
        detail = next(
            failure for failure in result.failures if failure.format == "jats"
        )
        self.assertEqual(detail.stage, "unsupported")
        self.assertEqual(detail.kind, "render")
        self.assertEqual(detail.message, "Unknown format: jats")

    def test_mixed_failure_detail_is_failing_pattern(self) -> None:
        result = synthetic_results()["mixed-fail.qmd"]
        failure = result.failures[0]

        self.assertEqual(
            detail_line(failure.message, failure.kind), "Illegal pattern found: Hello"
        )

    def test_synthetic_classes_and_skipped_reason(self) -> None:
        report = load_fixture("call-test-json-synthetic.json")
        files = {doc: f"tests/docs/smoke-all/{doc}" for doc in SYNTHETIC_DOCS}
        results = doc_results(report, files)
        by_file = dict(zip(files, results, strict=True))

        self.assertEqual([result.file for result in results], list(files.values()))
        self.assertEqual(by_file["positive-fail.qmd"].status, "positive-fail")
        self.assertEqual(by_file["mixed-fail.qmd"].status, "negative-fail")
        self.assertEqual(by_file["unsupported.qmd"].status, "unsupported")
        skipped = by_file["skipped.qmd"]
        self.assertEqual(skipped.status, "skipped")
        self.assertTrue(
            any(
                failure.stage == "skipped"
                and failure.message == "tests.run.ci is false"
                for failure in skipped.failures
            )
        )
        self.assertTrue(
            any(
                failure.format == "N/A" and failure.stage == "skipped"
                for failure in skipped.failures
            )
        )

    def test_should_error_render_failure_does_not_outrank_assertion(self) -> None:
        result = read_result(
            "call-test-json-should-error.json", "duplicate-key-yaml.qmd"
        )

        self.assertEqual(result.formats, {"html": "positive-fail"})
        self.assertEqual(len(result.failures), 1)
        self.assertEqual(result.failures[0].stage, "positive")
        self.assertEqual(result.failures[0].kind, "printsMessage")
        self.assertNotEqual(result.status, "render-failed")

    def test_prints_message_detail_names_the_missing_message(self) -> None:
        result = read_result(
            "call-test-json-should-error.json", "duplicate-key-yaml.qmd"
        )
        failure = result.failures[0]

        self.assertTrue(
            detail_line(failure.message, failure.kind).startswith(
                "Missing ERROR message matching"
            )
        )

    def test_skipped_unsupported_keeps_both_details(self) -> None:
        result = synthetic_results()["skipped-unsupported.qmd"]

        self.assertEqual(result.formats, {"html": "skipped"})
        self.assertEqual(result.status, "skipped")
        self.assertTrue(
            any(
                failure.stage == "skipped"
                and failure.message == "tests.run.ci is false"
                for failure in result.failures
            )
        )
        unsupported = next(
            failure for failure in result.failures if failure.stage == "unsupported"
        )
        self.assertEqual(unsupported.kind, "ensureDocxXpath")
        self.assertEqual(
            unsupported.message,
            "assertion kind 'ensureDocxXpath' is not implemented in q2",
        )

    def test_pass_and_unsupported_rolls_up_to_unsupported(self) -> None:
        result = synthetic_results()["pass-and-unsupported.qmd"]

        self.assertEqual(
            result.formats, {"html": "negative-only", "docx": "unsupported"}
        )
        self.assertEqual(result.status, "unsupported")

    def test_file_error_reason_becomes_file_detail(self) -> None:
        report = {
            "version": 1,
            "files": [
                {
                    "path": "bad-regex.qmd",
                    "status": "error",
                    "reason": "look-around is not supported",
                    "specs": [],
                }
            ],
        }

        result = doc_results(report, {"bad-regex.qmd": "bad-regex.qmd"})[0]

        self.assertEqual(result.status, "error")
        self.assertEqual(result.formats, {})
        self.assertEqual(len(result.failures), 1)
        self.assertEqual(result.failures[0].format, "N/A")
        self.assertEqual(result.failures[0].stage, "error")
        self.assertEqual(result.failures[0].message, "look-around is not supported")

    def test_expected_failure_fallback_keeps_render_detail(self) -> None:
        spec = {
            "format": "html",
            "status": "expected-failure",
            "reason": "plan x: y",
            "render": {"ok": False, "error": "boom"},
            "failures": [{"kind": "render-project", "message": "boom"}],
            "assertions": [
                assertion(status="not-run", negative=1),
            ],
        }
        report = composed_report([spec], status="expected-failure")

        result = doc_results(report, {"composed.qmd": "composed.qmd"})[0]

        self.assertEqual(result.formats, {"html": "q2-expected-failure"})
        self.assertEqual(result.status, "q2-expected-failure")
        render = next(failure for failure in result.failures if failure.stage == "render")
        self.assertEqual((render.kind, render.message), ("render-project", "boom"))
        self.assertTrue(
            any(
                failure.stage == "q2-status" and failure.message == "plan x: y"
                for failure in result.failures
            )
        )

    def test_expect_fail_with_unsupported_keeps_reason(self) -> None:
        # q2 reports an expected failure as `failed` when the spec also has an
        # unsupported assertion kind, and keeps the expect-fail reason.
        spec = {
            "format": "html",
            "status": "failed",
            "reason": "plan x.1: not yet",
            "render": {"ok": True},
            "failures": [],
            "assertions": [
                assertion(
                    kind="ensureFileRegexMatches",
                    positive=1,
                    message="Required pattern not found: x",
                ),
                assertion(
                    kind="ensureDocxXpath",
                    status="unsupported",
                    message="assertion kind 'ensureDocxXpath' is not implemented in q2",
                ),
            ],
        }

        result = composed_result([spec])

        self.assertEqual(result.formats, {"html": "q2-expected-failure"})
        self.assertTrue(
            any(
                failure.stage == "q2-status" and failure.message == "plan x.1: not yet"
                for failure in result.failures
            )
        )
        self.assertTrue(any(failure.stage == "unsupported" for failure in result.failures))

    def test_unsupported_outranks_project_warning(self) -> None:
        spec = fixture_spec(
            "call-test-json-project-implicit.json", "post-preview.qmd", "html"
        )
        unsupported = fixture_spec(
            "call-test-json-synthetic.json", "unsupported.qmd", "docx"
        )["assertions"][-1]
        spec["assertions"].append(unsupported)

        result = composed_result([spec])

        self.assertEqual(result.formats, {"html": "unsupported"})
        self.assertEqual(result.status, "unsupported")

    def test_should_error_alone_is_negative_only(self) -> None:
        spec = fixture_spec(
            "call-test-json-should-error.json", "duplicate-key-yaml.qmd", "html"
        )
        spec["status"] = "passed"
        spec["assertions"] = [
            item for item in spec["assertions"] if item["kind"] == "shouldError"
        ]

        result = composed_result([spec], status="passed")

        self.assertEqual(result.formats, {"html": "negative-only"})
        self.assertEqual(result.status, "negative-only")

    def test_explicit_project_warning_is_project_warning(self) -> None:
        spec = fixture_spec(
            "call-test-json-project-implicit.json", "post-preview.qmd", "html"
        )
        warning = next(
            item
            for item in spec["assertions"]
            if item["kind"] == "noErrorsOrWarnings"
        )
        warning["implicit"] = False

        result = composed_result([spec])

        self.assertEqual(result.formats, {"html": "project-warning"})
        self.assertEqual(result.status, "project-warning")

    def test_two_assertion_polarities_survive_round_trip(self) -> None:
        positive = fixture_spec(
            "call-test-json-synthetic.json", "positive-fail.qmd", "html"
        )["assertions"][0]
        negative = fixture_spec(
            "call-test-json-synthetic.json", "mixed-fail.qmd", "html"
        )["assertions"][0]
        negative["positive"] = 0
        negative["negative"] = 1
        spec = {
            "format": "html",
            "status": "failed",
            "reason": None,
            "render": {"ok": True, "error": None},
            "failures": [],
            "assertions": [positive, negative],
        }

        result = composed_result([spec])
        loaded = DocResult.from_dict(result.to_dict())

        self.assertEqual(
            [failure.stage for failure in result.failures], ["positive", "negative"]
        )
        self.assertEqual(
            [failure.stage for failure in loaded.failures], ["positive", "negative"]
        )
        self.assertEqual(loaded.formats, {"html": "positive-fail"})

    def test_assertion_polarity_counts_and_no_warning_message(self) -> None:
        cases = [
            ("positive", assertion(positive=1), "positive"),
            ("negative", assertion(negative=1), "negative"),
            ("zero non-implicit", assertion(), "unknown"),
            (
                "no warning line",
                assertion(
                    kind="noErrorsOrWarnings",
                    implicit=True,
                    message="Rendering failed with error: boom",
                ),
                "unknown",
            ),
        ]
        for name, item, expected in cases:
            with self.subTest(name):
                self.assertEqual(assertion_polarity(item), expected)

    def test_assertion_polarity_project_warning_codes(self) -> None:
        project = "Expected no errors or warnings:\n  - [WARN] Warning [Q-5-53]: setup"
        other = project + "\n  - [WARN] Warning [Q-2-58]: behavior"
        cases = [
            ("project only", project, "project-warning"),
            ("project and other", other, "unknown"),
        ]
        for name, message, expected in cases:
            with self.subTest(name):
                item = assertion(
                    kind="noErrorsOrWarnings", implicit=True, message=message
                )
                self.assertEqual(assertion_polarity(item), expected)

    def test_assertion_polarity_mixed_markers(self) -> None:
        positive_markers = (
            "Required pattern not found:",
            "Expected selector to match:",
            "Position assertion failed",
        )
        negative_markers = (
            "Illegal pattern found:",
            "Expected selector NOT to match:",
            "Negative assertion failed",
        )
        for marker in positive_markers:
            with self.subTest(marker=marker):
                item = assertion(positive=1, negative=1, message=marker)
                self.assertEqual(assertion_polarity(item), "positive")
        for marker in negative_markers:
            with self.subTest(marker=marker):
                item = assertion(positive=1, negative=1, message=marker)
                self.assertEqual(assertion_polarity(item), "negative")
        with self.subTest(marker="none"):
            item = assertion(positive=1, negative=1, message="something failed")
            self.assertEqual(assertion_polarity(item), "unknown")

    def test_detail_line_prefers_non_project_warning(self) -> None:
        message = (
            "Expected no errors or warnings, but found 2:\n"
            "  - [WARN] Warning [Q-5-53]: project setup\n"
            "  - [WARN] Warning [Q-2-58]: Quarto 1 diagram cell is not run"
        )

        self.assertEqual(
            detail_line(message, "noErrorsOrWarnings"),
            "[WARN] Warning [Q-2-58]: Quarto 1 diagram cell is not run",
        )

    def test_listed_file_missing_from_report_raises(self) -> None:
        report = load_fixture("call-test-json-15430.json")

        with self.assertRaisesRegex(RuntimeError, "missing.qmd"):
            doc_results(report, {"missing.qmd": "missing.qmd"})

    def test_unsupported_report_version_raises(self) -> None:
        report = load_fixture("call-test-json-15430.json")
        report["version"] = 2

        with self.assertRaisesRegex(RuntimeError, "version"):
            doc_results(report, {"issue-15430.qmd": "issue-15430.qmd"})

    def test_positive_pass_outranks_project_warning_in_rollup(self) -> None:
        positive = fixture_spec(
            "call-test-json-unknown-format.json", "12649.qmd", "html"
        )
        warning = fixture_spec(
            "call-test-json-project-implicit.json", "post-preview.qmd", "html"
        )
        warning["format"] = "typst"

        result = composed_result([positive, warning])

        self.assertEqual(
            result.formats, {"html": "positive-pass", "typst": "project-warning"}
        )
        self.assertEqual(result.status, "positive-pass")


if __name__ == "__main__":
    unittest.main()
