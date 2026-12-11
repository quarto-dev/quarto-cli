from __future__ import annotations

import json
import unittest

from dedupe import search_snapshot


def strand(strand_id: str, description: str) -> str:
    return json.dumps({"id": strand_id, "description": description})


class SearchSnapshotTests(unittest.TestCase):
    def test_issue_number_does_not_match_longer_number(self) -> None:
        jsonl = strand("strand-longer", "Upstream: quarto-cli#5301.")

        self.assertEqual(search_snapshot(jsonl, ["quarto-cli#530"]), [])

    def test_pull_number_does_not_match_longer_number(self) -> None:
        jsonl = strand("strand-longer", "Upstream: quarto-cli/pull/5301.")

        self.assertEqual(search_snapshot(jsonl, ["quarto-cli/pull/530"]), [])

    def test_issue_number_matches_at_end_of_text(self) -> None:
        jsonl = strand("strand-exact", "Upstream: quarto-cli#530")

        self.assertEqual(
            search_snapshot(jsonl, ["quarto-cli#530"]), ["strand-exact"]
        )

    def test_issue_number_matches_before_punctuation(self) -> None:
        jsonl = strand(
            "strand-exact", "Upstream: quarto-cli#530. The work is already tracked."
        )

        self.assertEqual(
            search_snapshot(jsonl, ["quarto-cli#530"]), ["strand-exact"]
        )

    def test_marker_still_matches_as_a_substring(self) -> None:
        marker = "<!-- quarto-cli-pr: 530 -->"
        jsonl = strand("strand-marker", f"Port the fix.\n{marker}")

        self.assertEqual(search_snapshot(jsonl, [marker]), ["strand-marker"])


if __name__ == "__main__":
    unittest.main()
