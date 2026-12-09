from __future__ import annotations

import unittest

from report import SEVERITY
from summary import format_summary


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


if __name__ == "__main__":
    unittest.main()
