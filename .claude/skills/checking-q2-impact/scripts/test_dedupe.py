from __future__ import annotations

import json
import unittest

from dedupe import dedupe_queries, search_snapshot
from test_record import make_row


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




class DedupeQueriesTests(unittest.TestCase):
    def test_tracker_id_in_evidence_is_a_query(self) -> None:
        row = make_row(
            "unclear",
            evidence=[
                "q2 already tracks the missing source internally as bd-hj1ehfn8, "
                "the id its Q-12-23 warning names."
            ],
        )

        self.assertIn("bd-hj1ehfn8", dedupe_queries(row))

    def test_evidence_without_tracker_id_adds_no_query(self) -> None:
        row = make_row("gap", evidence=["html: abcdefgh and bd-short are not ids"])

        self.assertEqual(
            dedupe_queries(row),
            [
                "<!-- quarto-cli-pr: 15481 -->",
                "quarto-cli#15481",
                "quarto-cli/pull/15481",
            ],
        )

    def test_tracker_id_query_finds_the_strand_in_a_snapshot(self) -> None:
        jsonl = "\n".join(
            [
                strand("bd-hj1ehfn8", "YAML-file item source for listings."),
                strand("bd-other000", "Unrelated."),
            ]
        )
        row = make_row("unclear", evidence=["tracked as bd-hj1ehfn8"])

        self.assertEqual(
            search_snapshot(jsonl, dedupe_queries(row)), ["bd-hj1ehfn8"]
        )

    def test_slug_tracker_id_is_a_query_whole(self) -> None:
        row = make_row(
            "gap",
            evidence=[
                "tracked as bd-adjacent-footnote-definitions-miif1k1z and "
                "bd-repo-actions-missing-99ezd2fe."
            ],
        )

        queries = dedupe_queries(row)
        self.assertIn("bd-adjacent-footnote-definitions-miif1k1z", queries)
        self.assertIn("bd-repo-actions-missing-99ezd2fe", queries)
        self.assertNotIn("bd-adjacent", queries)

    def test_short_suffix_slug_id_yields_no_fragment(self) -> None:
        row = make_row("gap", evidence=["tracked as bd-listing-template-068k."])

        self.assertEqual(
            [query for query in dedupe_queries(row) if query.startswith("bd-")], []
        )

    def test_id_inside_a_longer_name_is_not_a_query(self) -> None:
        for text in (
            "see bd-ngviwvun_notes.md",
            "see notes_bd-ngviwvun.md",
            "see xbd-ngviwvun",
            "see bd-ngviwvun-abcd",
        ):
            with self.subTest(text=text):
                row = make_row("gap", evidence=[text])
                self.assertEqual(
                    [q for q in dedupe_queries(row) if "bd-" in q], []
                )

    def test_id_next_to_punctuation_is_a_query(self) -> None:
        for text in (
            "(bd-hj1ehfn8)",
            "`bd-hj1ehfn8`",
            "bd-hj1ehfn8,",
            "strand:bd-hj1ehfn8",
            "bd-hj1ehfn8/",
        ):
            with self.subTest(text=text):
                row = make_row("gap", evidence=[text])
                self.assertIn("bd-hj1ehfn8", dedupe_queries(row))


if __name__ == "__main__":
    unittest.main()
