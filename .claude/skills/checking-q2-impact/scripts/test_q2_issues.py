from __future__ import annotations

import json
import unittest
from pathlib import Path

from q2_issues import OwnIssue, by_pr, fix_in_nightly, parse_own_issues

FIXTURES = Path(__file__).parent / "fixtures"


def own_issue(**overrides) -> OwnIssue:
    values = {
        "number": 1600,
        "pr": 15051,
        "kind": "port",
        "state": "CLOSED",
        "state_reason": "COMPLETED",
        "closed_at": "2026-12-16T21:47:30Z",
        "fix_commit": "032bf502dd9d8ca2197baaa7b71bd3887a43dd4b",
    }
    values.update(overrides)
    return OwnIssue(**values)


class OwnIssueTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        with (FIXTURES / "q2-own-issues.json").open(encoding="utf-8") as stream:
            cls.nodes = json.load(stream)

    def test_parse_real_search_nodes(self) -> None:
        issues = {issue.number: issue for issue in parse_own_issues(self.nodes)}
        self.assertEqual(
            issues[1600],
            own_issue(),
        )
        self.assertEqual(issues[1615].pr, 15443)
        self.assertEqual(
            issues[1615].fix_commit, "83f98ac452522dc28c29ef52e9c5eb0e49d76609"
        )
        # An open issue whose referencing PR is unmerged has no fix commit.
        self.assertEqual(issues[1601].state, "OPEN")
        self.assertIsNone(issues[1601].fix_commit)
        self.assertEqual(issues[1613].kind, "prerequisite")
        self.assertEqual(issues[1613].pr, 15481)
        self.assertEqual(issues[1613].ref, "quarto-dev/q2#1613")

    def test_issue_without_marker_or_known_title_is_ignored(self) -> None:
        nodes = [
            {**self.nodes[0], "body": "No marker."},
            {**self.nodes[0], "title": "Something else"},
        ]
        self.assertEqual(parse_own_issues(nodes), [])

    def test_closer_commit_wins_over_referencing_prs(self) -> None:
        node = {
            **self.nodes[0],
            "state": "CLOSED",
            "stateReason": "COMPLETED",
            "closedByPullRequestsReferences": {
                "nodes": [{"mergeCommit": {"oid": "aaa"}}]
            },
            "timelineItems": {
                "nodes": [{"closer": {"__typename": "Commit", "oid": "bbb"}}]
            },
        }
        self.assertEqual(parse_own_issues([node])[0].fix_commit, "bbb")

    def test_by_pr_groups_issues(self) -> None:
        grouped = by_pr(parse_own_issues(self.nodes))
        self.assertEqual([issue.number for issue in grouped[15051]], [1600])
        self.assertNotIn(15040, grouped)

    def test_fix_in_nightly_uses_compare_status(self) -> None:
        calls = []

        def compare(base: str, head: str) -> str:
            calls.append((base, head))
            return "behind"

        self.assertFalse(
            fix_in_nightly(own_issue(), "59d5235cd", None, compare=compare)
        )
        self.assertEqual(
            calls, [("032bf502dd9d8ca2197baaa7b71bd3887a43dd4b", "59d5235cd")]
        )
        for status in ("ahead", "identical"):
            self.assertTrue(
                fix_in_nightly(
                    own_issue(), "59d5235cd", None, compare=lambda b, h: status
                )
            )
        self.assertFalse(
            fix_in_nightly(
                own_issue(), "59d5235cd", None, compare=lambda b, h: "diverged"
            )
        )

    def test_fix_in_nightly_falls_back_to_close_time(self) -> None:
        def compare(base: str, head: str) -> str:
            raise AssertionError("no commit to compare")

        issue = own_issue(fix_commit=None)
        self.assertFalse(
            fix_in_nightly(issue, "ref", "2026-12-16T09:25:38Z", compare=compare)
        )
        self.assertTrue(
            fix_in_nightly(issue, "ref", "2026-12-17T09:25:38Z", compare=compare)
        )
        # A local q2 build has no publish time; the user pinned it on purpose.
        self.assertTrue(fix_in_nightly(issue, "ref", None, compare=compare))


if __name__ == "__main__":
    unittest.main()
