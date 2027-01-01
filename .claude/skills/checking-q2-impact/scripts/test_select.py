from __future__ import annotations

import copy
import json
import tempfile
import unittest
from pathlib import Path

from main import build_parser
from q2_issues import OwnIssue
from report import Area, DocResult, Report, TestFailure, read_report, write_report
from select_prs import (
    NotMerged,
    blocking_issue,
    build_row,
    is_final_labelled,
    parse_file_pages,
    parse_nightly,
    plan_backlog,
)

FIXTURES = Path(__file__).parent / "fixtures"


def load_fixture(name: str):
    with (FIXTURES / name).open(encoding="utf-8") as stream:
        return json.load(stream)


def candidate(number: int, merged: str, *labels: str) -> dict:
    return {
        "number": number,
        "mergedAt": f"2026-{merged}T00:00:00Z",
        "labels": [{"name": label} for label in labels],
    }


def issue(number: int, pr: int, kind: str = "port", state: str = "CLOSED",
          reason: str | None = "COMPLETED") -> OwnIssue:
    return OwnIssue(
        number=number,
        pr=pr,
        kind=kind,
        state=state,
        state_reason=reason if state == "CLOSED" else None,
        closed_at="2026-12-16T21:47:30Z" if state == "CLOSED" else None,
        fix_commit=f"fix{number}" if state == "CLOSED" else None,
    )


def plan(candidates, issues, *, recheck=False, fixed=()):
    own: dict[int, list[OwnIssue]] = {}
    for item in issues:
        own.setdefault(item.pr, []).append(item)
    checked = []

    def contains(item: OwnIssue) -> bool:
        checked.append(item.number)
        return item.number in fixed

    selected, messages, rechecks = plan_backlog(
        candidates, own, recheck=recheck, nightly_ref="59d5235cd", contains=contains
    )
    return [c["number"] for c in selected], [*messages, *rechecks.values()], checked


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

    def test_backlog_orders_fixed_in_q2_then_unchecked_then_unclear(self) -> None:
        numbers, messages, _ = plan(
            [
                candidate(3, "11-01", "q2-impact:unclear"),
                candidate(2, "12-05"),
                candidate(1, "12-01"),
                candidate(4, "10-01", "q2-impact:gap"),
            ],
            [issue(1600, 4)],
            fixed={1600},
        )
        self.assertEqual(numbers, [4, 1, 2, 3])
        self.assertIn(
            "rechecking PR 4: quarto-dev/q2#1600 closed as completed", messages
        )

    def test_final_labels_are_skipped_without_a_closed_issue(self) -> None:
        numbers, messages, checked = plan(
            [
                candidate(1, "12-01", "q2-impact:gap"),
                candidate(2, "12-01", "q2-impact:handled"),
                candidate(3, "12-01", "q2-impact:gap"),
            ],
            [issue(1601, 1, state="OPEN")],
        )
        self.assertEqual(numbers, [])
        self.assertEqual(messages, [])
        self.assertEqual(checked, [])

    def test_gap_whose_fix_is_not_in_nightly_is_skipped(self) -> None:
        numbers, messages, checked = plan(
            [candidate(15051, "12-04", "q2-impact:gap")], [issue(1600, 15051)]
        )
        self.assertEqual(numbers, [])
        self.assertEqual(checked, [1600])
        self.assertEqual(
            messages,
            [
                "skipped PR 15051: quarto-dev/q2#1600 is closed but its fix is "
                "not in nightly 59d5235cd"
            ],
        )

    def test_recheck_selects_a_gap_even_before_the_fix_reaches_nightly(self) -> None:
        numbers, messages, _ = plan(
            [candidate(15051, "12-04", "q2-impact:gap")],
            [issue(1600, 15051)],
            recheck=True,
        )
        self.assertEqual(numbers, [15051])
        self.assertEqual(messages, [])

    def test_not_planned_closure_is_not_reselected(self) -> None:
        numbers, messages, checked = plan(
            [candidate(1, "12-01", "q2-impact:gap")],
            [issue(1600, 1, reason="NOT_PLANNED")],
            fixed={1600},
        )
        self.assertEqual((numbers, messages, checked), ([], [], []))

    def test_closed_prerequisite_does_not_reselect_a_gap(self) -> None:
        numbers, _, _ = plan(
            [candidate(1, "12-01", "q2-impact:gap")],
            [issue(1613, 1, kind="prerequisite")],
            fixed={1613},
        )
        self.assertEqual(numbers, [])

    def test_open_prerequisite_blocks(self) -> None:
        numbers, messages, _ = plan(
            [candidate(15470, "12-01", "q2-impact:unclear")],
            [issue(1616, 15470, kind="prerequisite", state="OPEN")],
        )
        self.assertEqual(numbers, [])
        self.assertEqual(
            messages, ["skipped PR 15470: open prerequisite quarto-dev/q2#1616"]
        )

    def test_closed_prerequisite_blocks_until_its_fix_is_in_nightly(self) -> None:
        candidates = [candidate(15470, "12-01", "q2-impact:unclear")]
        issues = [issue(1616, 15470, kind="prerequisite")]
        numbers, messages, _ = plan(candidates, issues)
        self.assertEqual(numbers, [])
        self.assertEqual(
            messages,
            [
                "skipped PR 15470: prerequisite quarto-dev/q2#1616 is closed but "
                "its fix is not in nightly 59d5235cd"
            ],
        )
        numbers, messages, _ = plan(candidates, issues, fixed={1616})
        self.assertEqual((numbers, messages), ([15470], []))

    def test_not_planned_prerequisite_no_longer_blocks(self) -> None:
        numbers, _, checked = plan(
            [candidate(15470, "12-01", "q2-impact:unclear")],
            [issue(1616, 15470, kind="prerequisite", reason="NOT_PLANNED")],
        )
        self.assertEqual((numbers, checked), ([15470], []))

    def test_blocking_issue_for_a_named_pr(self) -> None:
        open_prerequisite = issue(1616, 15470, kind="prerequisite", state="OPEN")
        self.assertEqual(
            blocking_issue([issue(1600, 15470), open_prerequisite]),
            open_prerequisite,
        )
        self.assertIsNone(blocking_issue([issue(1616, 15470, kind="prerequisite")]))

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
