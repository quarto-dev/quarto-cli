from __future__ import annotations

import os
import tempfile
import unittest
from pathlib import Path

from record import (
    consume_approval,
    hide_local_paths,
    is_own_issue,
    known_issues,
    plan_writes,
    plan_digest,
    require_steps,
    saved_issue,
    unapproved_rows,
)
from report import Area, DocResult, Report, Row, TestFailure, read_report
from verdict import combine, resolve_areas


def make_row(verdict: str, **changes: object) -> Row:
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
        "linked_issues": [],
        "ci_green": True,
        "areas": [
            Area(
                area="callouts",
                paths=["src/resources/filters/customnodes/callout.lua"],
                q2="rust",
                formats="native",
                status=verdict,
                reason="agent confirmed the divergence",
            )
        ],
        "verdict": verdict,
        "evidence": ["html [ensureHtmlElements]: expected callout title"],
    }
    values.update(changes)
    return Row(**values)  # type: ignore[arg-type]


def plan(row: Row, **changes: object):
    values = {
        "q2_gap_label": "from-quarto-1",
        "q2_label_exists": True,
        "missing_labels": [],
    }
    values.update(changes)
    return plan_writes(row, **values)  # type: ignore[arg-type]


class RequireStepsTests(unittest.TestCase):
    def needs_test(self, **changes: object) -> Row:
        row = make_row("needs-check", smoke_docs=["tests/docs/smoke-all/a.qmd"])
        for name, value in changes.items():
            setattr(row, name, value)
        return row

    def test_untested_row_is_refused(self) -> None:
        with self.assertRaisesRegex(ValueError, "run test first"):
            require_steps(self.needs_test())

    def test_tested_row_without_fetched_docs_is_accepted(self) -> None:
        require_steps(
            self.needs_test(
                tested=True, reasons=["tests/docs/smoke-all/a.qmd: fixtures unavailable"]
            )
        )


class PlanWritesTests(unittest.TestCase):
    def test_handled_swaps_unclear_label(self) -> None:
        row = make_row("handled", labels=["q2-impact:unclear"])
        writes = plan(row)
        self.assertEqual([write.kind for write in writes], ["label-add", "label-remove"])
        self.assertEqual(writes[0].labels, ["q2-impact:handled"])
        self.assertEqual(writes[1].labels, ["q2-impact:unclear"])
        self.assertTrue(all(write.target == 15481 for write in writes))

    def test_gap_issue_without_q2_label(self) -> None:
        writes = plan(make_row("gap"), q2_label_exists=False)
        issue = next(write for write in writes if write.kind == "issue-create")
        self.assertEqual(issue.labels, [])
        self.assertEqual(
            issue.title,
            "Port from Quarto 1: Fix typeless Lua callouts and Typst callout titles",
        )
        self.assertIsNotNone(issue.body)
        self.assertIn("quarto-dev/quarto-cli#15481", issue.body or "")
        self.assertTrue((issue.body or "").endswith("<!-- quarto-cli-pr: 15481 -->"))

    def test_prerequisite_issue_and_unclear_label(self) -> None:
        row = make_row("unclear", prerequisite="citation elements")
        writes = plan(row)
        self.assertEqual(
            [write.kind for write in writes], ["issue-create", "label-add"]
        )
        issue = writes[0]
        self.assertEqual(
            issue.title, "Prerequisite for Quarto 1 port: citation elements"
        )
        self.assertEqual(issue.labels, ["from-quarto-1"])
        self.assertIn("quarto-dev/quarto-cli#15481", issue.body or "")
        self.assertIn("## Evidence", issue.body or "")
        self.assertIn("## Routing", issue.body or "")
        self.assertTrue((issue.body or "").endswith("<!-- quarto-cli-pr: 15481 -->"))
        self.assertEqual(writes[1].labels, ["q2-impact:unclear"])
        self.assertEqual(row.action, "file-prerequisite")

    def test_gap_issue_body_carries_agent_evidence_only(self) -> None:
        failure = TestFailure(
            format="html",
            kind="render",
            stage="render",
            message="Error: unrelated Lua filter error",
        )
        row = make_row(
            "needs-check",
            evidence=[],
            tests=[DocResult("callout-typeless.qmd", "failed", [failure])],
        )
        resolve_areas(row, "gap", None, ["Typst callout title differs from Quarto 1"])
        row.verdict, row.reasons = combine(row)
        body = plan(row)[0].body or ""
        self.assertIn("Typst callout title differs from Quarto 1", body)
        self.assertNotIn("unrelated Lua filter error", body)

    def test_prerequisite_title_hides_local_paths(self) -> None:
        home = str(Path.home())
        row = make_row("unclear", prerequisite=f"filter lookup from {home}/repro")
        self.assertEqual(
            plan(row)[0].title,
            "Prerequisite for Quarto 1 port: filter lookup from [home]/repro",
        )

    def test_own_issue_needs_marker_and_matching_title(self) -> None:
        marker = "body\n<!-- quarto-cli-pr: 15481 -->"
        gap = make_row("gap")
        prerequisite = make_row("unclear", prerequisite="citation elements")
        port_title = "Port from Quarto 1: Fix typeless Lua callouts"
        prereq_title = "Prerequisite for Quarto 1 port: citation elements"
        self.assertTrue(is_own_issue(gap, port_title, marker))
        self.assertFalse(is_own_issue(gap, prereq_title, marker))
        self.assertTrue(is_own_issue(prerequisite, prereq_title, marker))
        self.assertFalse(is_own_issue(prerequisite, port_title, marker))
        self.assertFalse(is_own_issue(gap, port_title, "no marker"))

    def test_prerequisite_with_dedupe_candidate_is_linked(self) -> None:
        row = make_row(
            "unclear",
            prerequisite="citation elements",
            existing=["quarto-dev/q2#1485"],
        )
        writes = plan(row)
        self.assertEqual([write.kind for write in writes], ["label-add"])
        self.assertEqual(writes[0].labels, ["q2-impact:unclear"])
        self.assertEqual(row.action, "link-existing")

    def test_issue_body_hides_local_home_and_temp_paths(self) -> None:
        home = str(Path.home())
        temp = tempfile.gettempdir()
        row = make_row(
            "gap",
            evidence=[
                f"q2 render {temp}{os.sep}q2-impact-pr-1{os.sep}doc.qmd failed",
                f"repro in {home.replace(os.sep, '/')}/scratch/doc.qmd",
            ],
        )
        row.areas[0].reason = f"agent: compared {home}{os.sep}out.html"
        issue = next(w for w in plan(row) if w.kind == "issue-create")
        body = issue.body or ""
        for local in {home, home.replace(os.sep, "/"), temp}:
            self.assertNotIn(local, body)
        self.assertIn("q2 render [tmp]/q2-impact-pr-1/doc.qmd failed", body)
        self.assertIn("repro in [home]/scratch/doc.qmd", body)
        self.assertIn("agent: compared [home]/out.html", body)

    def test_hide_local_paths_respects_path_boundaries(self) -> None:
        folders = [("/tmp", "[tmp]"), ("/tmp/jane-doe", "[home]")]
        text = (
            "ran ./tmp/repro.qmd and /tmp-old/a.qmd; "
            "wrote /tmp/x/out.html from /tmp/jane-doe/repro.qmd"
        )
        self.assertEqual(
            hide_local_paths(text, folders),
            "ran ./tmp/repro.qmd and /tmp-old/a.qmd; "
            "wrote [tmp]/x/out.html from [home]/repro.qmd",
        )

    def test_hide_local_paths_allows_period_at_path_boundary(self) -> None:
        self.assertEqual(
            hide_local_paths(
                "Ran from /tmp/jane-doe.",
                [("/tmp", "[tmp]"), ("/tmp/jane-doe", "[home]")],
            ),
            "Ran from [home].",
        )
        self.assertEqual(
            hide_local_paths("/home/alice.", [("/home/alice", "[home]")]),
            "[home].",
        )
        self.assertEqual(
            hide_local_paths("/home/alice.backup", [("/home/alice", "[home]")]),
            "/home/alice.backup",
        )

    def test_hide_local_paths_skips_filesystem_roots(self) -> None:
        text = "quarto-dev/quarto-cli#1 <!-- quarto-cli-pr: 1 -->"
        self.assertEqual(hide_local_paths(text, [("/", "[home]"), ("C:\\", "[tmp]")]), text)

    def test_existing_gap_issue_is_linked_not_recreated(self) -> None:
        row = make_row("gap", existing=["quarto-dev/q2#1485"])
        writes = plan(row)
        self.assertNotIn("issue-create", [write.kind for write in writes])
        self.assertEqual([write.kind for write in writes], ["label-add"])
        self.assertEqual(row.action, "link-existing")

    def test_missing_verdict_label_is_created_first(self) -> None:
        writes = plan(make_row("gap"), missing_labels=["q2-impact:gap"])
        self.assertEqual(writes[0].kind, "label-create")
        self.assertEqual(writes[0].labels, ["q2-impact:gap"])

    def test_issue_is_created_before_final_label(self) -> None:
        writes = plan(make_row("gap"))
        self.assertEqual([write.kind for write in writes], ["issue-create", "label-add"])

    def test_own_issue_from_partial_failure_is_reused(self) -> None:
        row = make_row("gap", q2_issue="quarto-dev/q2#2000", q2_issue_kind="port")
        writes = plan(row)
        self.assertEqual([write.kind for write in writes], ["label-add"])

    def test_saved_prerequisite_issue_does_not_stand_in_for_gap(self) -> None:
        row = make_row(
            "gap",
            q2_issue="quarto-dev/q2#2000",
            q2_issue_kind="prerequisite",
            existing=["quarto-dev/q2#2000"],
        )
        self.assertIsNone(saved_issue(row))
        self.assertEqual(plan(row)[0].kind, "label-add")
        self.assertEqual(row.action, "link-existing")
        writes = plan(row, file_anyway=True)
        self.assertEqual([write.kind for write in writes], ["issue-create", "label-add"])

    def test_saved_issue_of_another_kind_stays_a_candidate(self) -> None:
        row = make_row(
            "gap", q2_issue="quarto-dev/q2#2000", q2_issue_kind="prerequisite"
        )
        saved, existing = known_issues(row)
        self.assertIsNone(saved)
        self.assertIn("quarto-dev/q2#2000", existing)

    def test_saved_issue_without_kind_is_not_trusted(self) -> None:
        self.assertIsNone(saved_issue(make_row("gap", q2_issue="quarto-dev/q2#2000")))

    def test_file_anyway_overrides_ambiguous_hit_only(self) -> None:
        row = make_row("gap", existing=["quarto-dev/q2#1485"])
        writes = plan(row, file_anyway=True)
        self.assertIn("issue-create", [write.kind for write in writes])

        own = make_row("gap", existing=["quarto-dev/q2#2000"])
        writes = plan(own, file_anyway=True, own_issue="quarto-dev/q2#2000")
        self.assertNotIn("issue-create", [write.kind for write in writes])

    def test_quarto_cli_writes_are_labels_only(self) -> None:
        for verdict in ["gap", "unclear", "pending-revendor", "handled", "not-applicable"]:
            with self.subTest(verdict=verdict):
                writes = plan(make_row(verdict), missing_labels=[f"q2-impact:{verdict}"])
                for write in writes:
                    if write.repo == "quarto-dev/quarto-cli":
                        self.assertTrue(write.kind.startswith("label-"))


class ApprovedPlanTests(unittest.TestCase):
    def test_digest_changes_with_a_new_candidate(self) -> None:
        row = make_row("gap", existing=["quarto-dev/q2#1485"])
        writes = plan(row, file_anyway=True)
        approved = plan_digest(row, writes)
        row.existing.append("quarto-dev/q2#1600")
        self.assertNotEqual(plan_digest(row, plan(row, file_anyway=True)), approved)

    def test_digest_changes_with_issue_text(self) -> None:
        row = make_row("gap")
        approved = plan_digest(row, plan(row))
        row.evidence = ["a different agent finding"]
        self.assertNotEqual(plan_digest(row, plan(row)), approved)

    def test_digest_is_stable_for_the_same_plan(self) -> None:
        row = make_row("gap", existing=["quarto-dev/q2#1485"])
        self.assertEqual(plan_digest(row, plan(row)), plan_digest(row, plan(row)))

    def test_apply_consumes_the_saved_approval(self) -> None:
        row = make_row("gap", plan_digest="aaa")
        report = Report(
            version=1,
            created="2026-12-10T00:00:00Z",
            q2_version="nightly",
            q2_ref="0123abcd",
            q2_bin=None,
            strand_source=None,
            rows={str(row.number): row},
        )
        with tempfile.TemporaryDirectory() as temp:
            path = str(Path(temp) / "report.json")
            consume_approval(path, report)
            saved = read_report(path).rows[str(row.number)]
        self.assertIsNone(saved.plan_digest)
        self.assertEqual(unapproved_rows([saved], {row.number: "aaa"}), [row.number])

    def test_unapproved_rows_lists_changed_and_missing_plans(self) -> None:
        same, changed, missing = make_row("gap"), make_row("gap"), make_row("gap")
        same.number, changed.number, missing.number = 1, 2, 3
        same.plan_digest, changed.plan_digest = "aaa", "bbb"
        digests = {1: "aaa", 2: "ccc", 3: "ddd"}
        self.assertEqual(unapproved_rows([same, changed, missing], digests), [2, 3])


if __name__ == "__main__":
    unittest.main()
