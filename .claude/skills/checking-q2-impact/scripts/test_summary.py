from __future__ import annotations

import unittest

from q2_issues import OwnIssue
from report import SEVERITY
from summary import attach_issues, format_summary


def issue(number: int, pr: int, kind: str, state: str, reason: str | None) -> OwnIssue:
    return OwnIssue(
        number=number,
        pr=pr,
        kind=kind,
        state=state,
        state_reason=reason,
        closed_at=None,
        fix_commit=None,
    )


OWN = {
    15051: [issue(1600, 15051, "port", "CLOSED", "COMPLETED")],
    14754: [issue(1601, 14754, "port", "OPEN", None)],
    15045: [issue(1599, 15045, "prerequisite", "CLOSED", "NOT_PLANNED")],
}


class SummaryTests(unittest.TestCase):
    def test_format_summary_lists_gaps_and_every_verdict(self) -> None:
        by_verdict = {
            "gap": [
                {
                    "number": 15481,
                    "title": "Fix typeless Lua callouts and Typst callout titles",
                    "mergedAt": "2026-12-08T12:34:56Z",
                },
                {
                    "number": 15482,
                    "title": "Another gap",
                    "mergedAt": "2026-12-09T01:02:03Z",
                },
            ]
        }

        output = format_summary(by_verdict)
        lines = output.splitlines()

        self.assertEqual(lines[0], "gap (2)")
        self.assertIn(
            "#15481 Fix typeless Lua callouts and Typst callout titles (2026-12-08)",
            lines,
        )
        self.assertIn("#15482 Another gap (2026-12-09)", lines)
        for verdict in SEVERITY:
            expected_count = 2 if verdict == "gap" else 0
            self.assertIn(f"{verdict} ({expected_count})", lines)

    def test_format_summary_shows_q2_issue_state(self) -> None:
        by_verdict = attach_issues(
            {
                "gap": [
                    {"number": 15051, "title": "Callout title", "mergedAt": "2026-12-04T00:00:00Z"},
                    {"number": 14754, "title": "Navbar search", "mergedAt": "2026-12-03T00:00:00Z"},
                ],
                "unclear": [
                    {"number": 15045, "title": "Listing contents", "mergedAt": "2026-12-02T00:00:00Z"},
                ],
            },
            OWN,
        )
        lines = format_summary(by_verdict).splitlines()

        self.assertEqual(lines[0], "gap (2, 1 closed in q2)")
        self.assertIn(
            "#15051 Callout title (2026-12-04) quarto-dev/q2#1600 closed (completed)",
            lines,
        )
        self.assertIn(
            "#14754 Navbar search (2026-12-03) quarto-dev/q2#1601 open", lines
        )
        self.assertIn("unclear (1, 1 closed in q2)", lines)
        self.assertIn(
            "#15045 Listing contents (2026-12-02) "
            "quarto-dev/q2#1599 prerequisite closed (not planned)",
            lines,
        )

    def test_attach_issues_adds_json_fields(self) -> None:
        by_verdict = attach_issues(
            {"gap": [{"number": 15051, "title": "t", "mergedAt": "2026-12-04T00:00:00Z"}],
             "handled": [{"number": 15040, "title": "t", "mergedAt": "2026-12-04T00:00:00Z"}]},
            OWN,
        )
        self.assertEqual(
            by_verdict["gap"][0]["q2_issues"],
            [
                {
                    "ref": "quarto-dev/q2#1600",
                    "kind": "port",
                    "state": "CLOSED",
                    "state_reason": "COMPLETED",
                }
            ],
        )
        self.assertEqual(by_verdict["handled"][0]["q2_issues"], [])


if __name__ == "__main__":
    unittest.main()
