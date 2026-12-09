from __future__ import annotations

import unittest

from record import plan_writes
from report import Area, Row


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
        row = make_row("gap", q2_issue="quarto-dev/q2#2000")
        writes = plan(row)
        self.assertEqual([write.kind for write in writes], ["label-add"])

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


if __name__ == "__main__":
    unittest.main()
