from __future__ import annotations

import copy
import json
import tempfile
import unittest
from pathlib import Path

from main import build_parser
from report import Area, DocResult, Report, TestFailure, read_report, write_report
from select_prs import (
    NotMerged,
    blocked_prs,
    build_row,
    is_final_labelled,
    order_backlog,
    parse_file_pages,
    parse_nightly,
)

FIXTURES = Path(__file__).parent / "fixtures"


def load_fixture(name: str):
    with (FIXTURES / name).open(encoding="utf-8") as stream:
        return json.load(stream)


class SelectTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.pr = load_fixture("pr-15481.json")
        cls.files = load_fixture("pr-15481-files.json")
        cls.release = load_fixture("release-nightly.json")
        cls.open_pr = load_fixture("pr-open.json")

    def test_parse_nightly(self) -> None:
        self.assertEqual(
            parse_nightly(
                {"name": "q2 nightly 2.0.51-nightly.20261209 (888a7eab1)"}
            ),
            ("2.0.51-nightly.20261209", "888a7eab1"),
        )
        self.assertEqual(parse_nightly(self.release)[1], "888a7eab1")
        with self.assertRaises(ValueError):
            parse_nightly({"name": "q2 nightly 2.0.51-nightly.20261209"})

    def test_build_row_from_real_output(self) -> None:
        row = build_row(self.pr, self.files)
        self.assertEqual(
            row.merge_commit, "0af78e312328ee5cb3d23b920ca0617771794d71"
        )
        self.assertEqual(len(row.files), 14)
        self.assertIn("src/resources/filters/customnodes/callout.lua", row.files)
        self.assertEqual(row.head_repo, "quarto-dev/quarto-cli")
        self.assertTrue(row.ci_green)
        status_contexts = [
            check
            for check in self.pr["statusCheckRollup"]
            if check["__typename"] == "StatusContext"
        ]
        self.assertEqual(len(status_contexts), 2)
        self.assertTrue(
            all(
                "conclusion" not in check and check["state"] == "SUCCESS"
                for check in status_contexts
            )
        )

    def test_empty_rollup_is_not_green(self) -> None:
        pr = copy.deepcopy(self.pr)
        pr["statusCheckRollup"] = []
        self.assertFalse(build_row(pr, self.files).ci_green)

    def test_failed_check_is_not_green(self) -> None:
        pr = copy.deepcopy(self.pr)
        check = next(
            item
            for item in pr["statusCheckRollup"]
            if item["__typename"] == "CheckRun"
        )
        check["conclusion"] = "FAILURE"
        self.assertFalse(build_row(pr, self.files).ci_green)

    def test_rollup_without_smoke_checks_is_not_green(self) -> None:
        pr = copy.deepcopy(self.pr)
        pr["statusCheckRollup"] = [
            check
            for check in pr["statusCheckRollup"]
            if not (
                check["__typename"] == "CheckRun"
                and "Run smoke" in check.get("name", "")
            )
        ]
        for check in pr["statusCheckRollup"]:
            if check["__typename"] == "CheckRun":
                check["conclusion"] = "SUCCESS"
        self.assertFalse(build_row(pr, self.files).ci_green)

    def test_feature_format_smoke_checks_alone_are_not_green(self) -> None:
        pr = copy.deepcopy(self.pr)
        pr["statusCheckRollup"] = [
            check
            for check in pr["statusCheckRollup"]
            if check.get("workflowName") != "Parallel Smokes Tests"
        ]
        self.assertTrue(
            any("Run smoke" in c.get("name", "") for c in pr["statusCheckRollup"])
        )
        self.assertFalse(build_row(pr, self.files).ci_green)

    def test_skipped_smoke_all_checks_are_not_green(self) -> None:
        pr = copy.deepcopy(self.pr)
        for check in pr["statusCheckRollup"]:
            if check.get("workflowName") == "Parallel Smokes Tests":
                check["conclusion"] = "SKIPPED"
        self.assertFalse(build_row(pr, self.files).ci_green)

    def test_deleted_head_repository_is_allowed(self) -> None:
        pr = copy.deepcopy(self.pr)
        pr["headRepository"] = None
        pr["headRepositoryOwner"] = None
        self.assertIsNone(build_row(pr, self.files).head_repo)

    def test_order_backlog_puts_recurring_unclear_rows_last(self) -> None:
        candidates = [
            {"number": 3, "mergedAt": "2026-11-01T00:00:00Z", "labels": [{"name": "q2-impact:unclear"}]},
            {"number": 2, "mergedAt": "2026-12-05T00:00:00Z", "labels": []},
            {"number": 1, "mergedAt": "2026-12-01T00:00:00Z", "labels": []},
        ]
        self.assertEqual(
            [candidate["number"] for candidate in order_backlog(candidates)],
            [1, 2, 3],
        )

    def test_open_pr_is_refused(self) -> None:
        with self.assertRaises(NotMerged) as caught:
            build_row(self.open_pr, [])
        self.assertEqual(
            str(caught.exception),
            f"PR {self.open_pr['number']} is not merged; only merged PRs are checked",
        )

    def test_final_labels(self) -> None:
        self.assertFalse(is_final_labelled(["q2-impact:unclear"]))
        self.assertTrue(is_final_labelled(["q2-impact:gap"]))
        self.assertFalse(is_final_labelled(["q2"]))

    def test_blocked_prs_finds_marker_anywhere_in_body(self) -> None:
        issues = [
            {
                "number": 101,
                "title": "Prerequisite for Quarto 1 port: citation elements",
                "state": "OPEN",
                "body": (
                    "Blocks quarto-dev/quarto-cli#15470.\n\n"
                    "<!-- quarto-cli-pr: 15470 -->\n\n"
                    "Resume selection when this issue closes."
                ),
            }
        ]
        self.assertEqual(blocked_prs(issues), {15470})

    def test_blocked_prs_ignores_closed_issues(self) -> None:
        issues = [
            {
                "number": 102,
                "title": "Prerequisite for Quarto 1 port: citation elements",
                "state": "CLOSED",
                "body": "<!-- quarto-cli-pr: 15470 -->",
            }
        ]
        self.assertEqual(blocked_prs(issues), set())

    def test_blocked_prs_ignores_other_issue_titles(self) -> None:
        issues = [
            {
                "number": 103,
                "title": "Port from Quarto 1: citation elements",
                "state": "OPEN",
                "body": "<!-- quarto-cli-pr: 15470 -->",
            },
            {
                "number": 104,
                "title": "Prerequisite for Quarto 1 port: citation elements",
                "state": "OPEN",
                "body": "No blocked PR marker is present.",
            },
        ]
        self.assertEqual(blocked_prs(issues), set())

    def test_paginated_file_output_is_concatenated(self) -> None:
        output = json.dumps(self.files[:7]) + "\n" + json.dumps(self.files[7:])
        self.assertEqual(parse_file_pages(output), self.files)
        self.assertEqual(len(build_row(self.pr, parse_file_pages(output)).files), 14)

    def test_report_round_trip_with_areas_and_tests(self) -> None:
        row = build_row(self.pr, self.files)
        row.areas = [
            Area(
                area="callouts",
                paths=["src/resources/filters/customnodes/callout.lua"],
                q2="vendored",
                formats="all",
                status="pending-revendor",
                reason="pandoc-filters pinned at v1.11.6",
                asset="pandoc-filters",
                asset_ref="v1.11.6",
            )
        ]
        row.tests = [
            DocResult(
                file="tests/docs/smoke-all/example.qmd",
                status="failed",
                failures=[
                    TestFailure(
                        format="typst",
                        kind="ensureTypstFileRegexMatches",
                        stage="assertion",
                        message="Required pattern not found: example",
                    )
                ],
            )
        ]
        report = Report(
            version=1,
            created="2026-12-09T00:00:00Z",
            q2_version="2.0.51-nightly.20261209",
            q2_ref="888a7eab1",
            q2_bin=None,
            strand_source=None,
            rows={str(row.number): row},
        )
        with tempfile.TemporaryDirectory() as directory:
            path = str(Path(directory) / "report.json")
            write_report(path, report)
            loaded = read_report(path)
        self.assertEqual(loaded.to_dict(), report.to_dict())
        self.assertIsInstance(loaded.rows["15481"].areas[0], Area)
        self.assertIsInstance(loaded.rows["15481"].tests[0].failures[0], TestFailure)

    def test_main_registers_every_subcommand(self) -> None:
        parser = build_parser()
        invocations = [
            ["select", "15481", "--report", "r.json"],
            ["classify", "--report", "r.json"],
            ["test", "--report", "r.json"],
            [
                "set-verdict",
                "--report",
                "r.json",
                "--pr",
                "15481",
                "--status",
                "gap",
                "--evidence",
                "reproduced",
            ],
            ["record", "--report", "r.json"],
            ["summary"],
        ]
        self.assertEqual(
            [parser.parse_args(invocation).command for invocation in invocations],
            ["select", "classify", "test", "set-verdict", "record", "summary"],
        )


if __name__ == "__main__":
    unittest.main()
