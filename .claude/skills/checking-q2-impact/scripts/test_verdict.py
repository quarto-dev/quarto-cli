from __future__ import annotations

import contextlib
import io
import json
import tempfile
import unittest
from pathlib import Path

from call_test_report import doc_results
from dedupe import dedupe_queries, search_snapshot
from main import build_parser
from report import Area, DocResult, Report, Row, read_report
from verdict import combine, resolve_areas


def make_row(areas: list[Area], **changes: object) -> Row:
    values = {
        "number": 15481,
        "title": "Fix typeless Lua callouts and Typst callout titles",
        "state": "MERGED",
        "merged_at": "2026-12-08T12:34:56Z",
        "merged_by": "maintainer",
        "merge_commit": "0af78e312328ee5cb3d23b920ca0617771794d71",
        "head_sha": "0123456789abcdef",
        "head_repo": "quarto-dev/quarto-cli",
        "labels": [],
        "files": [],
        "file_status": {},
        "linked_issues": [15400],
        "ci_green": True,
        "areas": areas,
    }
    values.update(changes)
    return Row(**values)  # type: ignore[arg-type]


def area(
    name: str,
    status: str,
    *,
    q2: str = "rust",
    area_id: str | None = None,
    paths: list[str] | None = None,
) -> Area:
    return Area(
        area=name,
        paths=paths if paths is not None else [f"src/{name}.ts"],
        q2=q2,
        formats="all",
        status=status,
        reason="test area",
        id=area_id or name,
    )


def json_result(fixture: str, file: str) -> DocResult:
    path = Path(__file__).parent / "fixtures" / fixture
    report = json.loads(path.read_text(encoding="utf-8"))
    return doc_results(report, {file: file})[0]


class CombineTests(unittest.TestCase):
    def test_pending_revendor_outranks_not_applicable(self) -> None:
        row = make_row([area("docs", "not-applicable"), area("filter", "pending-revendor")])
        self.assertEqual(combine(row)[0], "pending-revendor")

    def test_leftover_needs_check_is_unclear_without_tests(self) -> None:
        row = make_row([area("render", "handled"), area("format", "needs-check")])
        verdict, reasons = combine(row)
        self.assertEqual(verdict, "unclear")
        self.assertIn("format: test area", reasons)

    def test_positive_added_doc_with_green_ci_is_unclear(self) -> None:
        result = json_result("call-test-json-synthetic.json", "positive-fail.qmd")
        row = make_row(
            [area("render", "needs-check"), area("filter", "pending-revendor")],
            files=[result.file],
            file_status={result.file: "added"},
            tests=[result],
        )
        verdict, _ = combine(row)
        self.assertEqual(verdict, "unclear")
        self.assertEqual(
            row.test_evidence,
            [
                "positive-fail.qmd: positive-fail (html positive-fail)",
                "positive-fail.qmd html [ensureHtmlElements] positive: "
                "Expected selector to match: div.not-there",
            ],
        )

    def test_15481_render_errors_are_evidence_for_unclear_row(self) -> None:
        result = json_result(
            "call-test-json-callout-typeless.json", "callout-typeless.qmd"
        )
        row = make_row(
            [area("render", "needs-check")],
            files=[result.file],
            file_status={result.file: "added"},
            tests=[result],
        )
        verdict, _ = combine(row)
        self.assertEqual(verdict, "unclear")
        self.assertEqual(len(row.test_evidence), 5)
        self.assertEqual(
            [item.split()[1] for item in row.test_evidence[1:]],
            ["html", "latex", "docx", "typst"],
        )
        self.assertTrue(all("[render] render:" in item for item in row.test_evidence[1:]))

    def test_rerun_drops_test_evidence_from_earlier_results(self) -> None:
        failed = json_result(
            "call-test-json-callout-typeless.json", "callout-typeless.qmd"
        )
        row = make_row([area("render", "needs-check")], tests=[failed])
        combine(row)
        row.tests = [json_result("call-test-json-15430.json", "issue-15430.qmd")]
        combine(row)
        self.assertFalse(any("[render] render:" in item for item in row.evidence))
        self.assertFalse(any("[render] render:" in item for item in row.test_evidence))

    def test_all_not_applicable(self) -> None:
        row = make_row([area("docs", "not-applicable"), area("ci", "not-applicable")])
        self.assertEqual(combine(row)[0], "not-applicable")


class CombineReasonTests(unittest.TestCase):
    def unresolved_row(self) -> Row:
        passed = json_result("call-test-json-15430.json", "issue-15430.qmd")
        return make_row([area("render", "needs-check")], tests=[passed], tested=True)

    def test_unresolved_row_lists_ci_hint_last(self) -> None:
        row = self.unresolved_row()
        _, reasons = combine(row)
        self.assertEqual(reasons[0], "render: test area")
        self.assertEqual(reasons[-1], "Quarto 1 CI hint: green")

    def test_agent_decision_replaces_pre_agent_reasons(self) -> None:
        row = self.unresolved_row()
        row.verdict, row.reasons = combine(row)
        resolve_areas(row, "handled", None, ["q2 renders the same output"])
        _, reasons = combine(row)
        self.assertEqual(reasons, ["render: agent: q2 renders the same output"])

    def test_gap_row_states_the_agent_reason(self) -> None:
        row = self.unresolved_row()
        resolve_areas(row, "gap", None, ["q2 drops the callout title"])
        verdict, reasons = combine(row)
        self.assertEqual(verdict, "gap")
        self.assertIn("render: agent: q2 drops the callout title", reasons)

    def test_prerequisite_reason_survives_recompute(self) -> None:
        row = self.unresolved_row()
        resolve_areas(
            row, "unclear", None, ["needs citations"], prerequisite="citation elements"
        )
        row.verdict, row.reasons = combine(row)
        _, reasons = combine(row)
        self.assertIn(
            "render: blocked by missing q2 prerequisite: citation elements", reasons
        )

    def test_legacy_report_recompute_removes_old_pass_wording(self) -> None:
        doc = "tests/docs/smoke-all/a.qmd"
        old = f"{doc}: passed; per-assertion output unavailable"
        row = make_row(
            [area("render", "needs-check")],
            tests=[DocResult(doc, "passed", [])],
            tested=True,
            reasons=[old],
            test_evidence=[old],
        )
        report = Report(
            version=1,
            created="2026-12-09T00:00:00Z",
            q2_version="nightly",
            q2_ref="0123456789abcdef",
            q2_bin="q2",
            strand_source=None,
            rows={str(row.number): row},
        )
        data = report.to_dict()
        del data["rows"][str(row.number)]["tests"][0]["formats"]
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "report.json"
            path.write_text(json.dumps(data), encoding="utf-8")
            loaded = read_report(str(path)).rows[str(row.number)]

        self.assertEqual(loaded.tests[0].status, "legacy-passed")
        _, reasons = combine(loaded)
        self.assertIn(
            f"{doc}: saved from q2 text output (passed); select into a new "
            "report for per-assertion results",
            reasons,
        )
        self.assertFalse(any(old in item for item in reasons))
        self.assertFalse(any(old in item for item in loaded.test_evidence))

    def test_unavailable_fixture_reason_survives_recompute(self) -> None:
        missing = DocResult("tests/docs/smoke-all/a.qmd", "unavailable", [])
        row = make_row([area("render", "needs-check")], tests=[missing], tested=True)
        row.verdict, row.reasons = combine(row)
        _, reasons = combine(row)
        self.assertIn("tests/docs/smoke-all/a.qmd: fixtures unavailable", reasons)


class DedupeTests(unittest.TestCase):
    def test_queries_include_marker_pr_and_linked_issues(self) -> None:
        queries = dedupe_queries(make_row([area("render", "gap")]))
        self.assertEqual(
            queries,
            [
                "<!-- quarto-cli-pr: 15481 -->",
                "quarto-cli#15481",
                "quarto-cli/pull/15481",
                "quarto-cli#15400",
            ],
        )

    def test_search_snapshot_finds_real_strand_text(self) -> None:
        fixture = Path(__file__).parent / "fixtures" / "snapshot-sample.jsonl"
        self.assertEqual(
            search_snapshot(
                fixture.read_text(encoding="utf-8"), ["quarto-cli#15117"]
            ),
            ["bd-ngviwvun"],
        )


class ResolveAreasTests(unittest.TestCase):
    def test_handled_native_area_does_not_hide_pending_hybrid(self) -> None:
        row = make_row(
            [
                area("callouts", "needs-check"),
                area("callouts", "pending-revendor", q2="vendored"),
            ]
        )
        resolve_areas(row, "handled", ["callouts"], ["Native rendering matches"])
        self.assertEqual(combine(row)[0], "pending-revendor")
        self.assertEqual(row.areas[0].reason, "agent: Native rendering matches")
        self.assertEqual(row.evidence, ["Native rendering matches"])

    def test_resolved_gap_wins(self) -> None:
        row = make_row(
            [
                area("callouts", "needs-check"),
                area("callouts", "pending-revendor", q2="vendored"),
            ]
        )
        resolve_areas(row, "gap", None, ["Reproduced divergence"])
        self.assertEqual(combine(row)[0], "gap")

    def test_omitting_area_with_multiple_needs_check_is_an_error(self) -> None:
        row = make_row([area("render", "needs-check"), area("format", "needs-check")])
        with self.assertRaises(ValueError):
            resolve_areas(row, "handled", None, ["Only one was checked"])

    def test_bare_name_with_multiple_matches_is_an_error(self) -> None:
        row = make_row(
            [
                area(
                    "unmapped",
                    "needs-check",
                    area_id="unmapped-1",
                    paths=["foo/bar.txt"],
                ),
                area(
                    "unmapped",
                    "needs-check",
                    area_id="unmapped-2",
                    paths=["foo/baz.txt"],
                ),
            ]
        )
        with self.assertRaises(ValueError) as caught:
            resolve_areas(row, "handled", ["unmapped"], ["Checked one path"])
        message = str(caught.exception)
        self.assertIn("unmapped-1: foo/bar.txt", message)
        self.assertIn("unmapped-2: foo/baz.txt", message)
        self.assertEqual(
            [item.status for item in row.areas], ["needs-check", "needs-check"]
        )
        self.assertEqual(row.evidence, [])

    def test_bare_name_is_ambiguous_after_one_match_was_resolved(self) -> None:
        row = make_row(
            [
                area("unmapped", "needs-check", area_id="unmapped-1", paths=["a.txt"]),
                area("unmapped", "needs-check", area_id="unmapped-2", paths=["b.txt"]),
            ]
        )
        resolve_areas(row, "handled", ["unmapped-2"], ["Checked b.txt"])
        with self.assertRaises(ValueError):
            resolve_areas(row, "handled", ["unmapped"], ["Checked b.txt again"])
        self.assertEqual(row.areas[0].status, "needs-check")

    def test_area_id_selects_only_that_unmapped_area(self) -> None:
        row = make_row(
            [
                area(
                    "unmapped",
                    "needs-check",
                    area_id="unmapped-1",
                    paths=["foo/bar.txt"],
                ),
                area(
                    "unmapped",
                    "needs-check",
                    area_id="unmapped-2",
                    paths=["foo/baz.txt"],
                ),
            ]
        )
        resolve_areas(row, "handled", ["unmapped-2"], ["Checked foo/baz.txt"])
        self.assertEqual(
            [item.status for item in row.areas], ["needs-check", "handled"]
        )
        self.assertEqual(row.areas[0].reason, "test area")
        self.assertEqual(row.areas[1].reason, "agent: Checked foo/baz.txt")

    def test_prerequisite_requires_unclear_status(self) -> None:
        row = make_row([area("render", "needs-check")])
        with self.assertRaisesRegex(
            ValueError, "--prerequisite requires --status unclear"
        ):
            resolve_areas(
                row,
                "handled",
                None,
                ["Native rendering matches"],
                prerequisite="citation elements",
            )
        self.assertIsNone(row.prerequisite)
        self.assertEqual(row.areas[0].status, "needs-check")

    def test_prerequisite_sets_field_and_reason(self) -> None:
        row = make_row([area("render", "needs-check")])
        resolve_areas(
            row,
            "unclear",
            None,
            ["Cannot test role attributes until citations render"],
            prerequisite="citation elements",
        )
        self.assertEqual(row.prerequisite, "citation elements")
        self.assertEqual(
            row.areas[0].reason,
            "blocked by missing q2 prerequisite: citation elements",
        )
        self.assertEqual(row.areas[0].status, "unclear")

    def test_empty_evidence_is_a_value_error(self) -> None:
        row = make_row([area("render", "needs-check")])
        with self.assertRaisesRegex(ValueError, "non-empty evidence line"):
            resolve_areas(row, "handled", None, [""])


class ParserTests(unittest.TestCase):
    def test_select_rejects_pr_number_with_backlog(self) -> None:
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
            build_parser().parse_args(["select", "15481", "--backlog", "--report", "r.json"])

    def test_set_verdict_accepts_prerequisite(self) -> None:
        args = build_parser().parse_args(
            [
                "set-verdict",
                "--report",
                "r.json",
                "--pr",
                "15481",
                "--status",
                "unclear",
                "--evidence",
                "Citations do not render",
                "--prerequisite",
                "citation elements",
            ]
        )
        self.assertEqual(args.prerequisite, "citation elements")


if __name__ == "__main__":
    unittest.main()
