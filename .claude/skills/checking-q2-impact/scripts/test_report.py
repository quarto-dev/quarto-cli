from __future__ import annotations

import unittest

from report import Area, DocResult, Report, Row


def make_report() -> Report:
    area = Area(
        area="callouts",
        paths=["src/resources/filters/customnodes/callout.lua"],
        q2="vendored",
        formats="all",
        status="needs-check",
        reason="registry note requires review",
        asset="pandoc-filters",
        asset_ref="v1.11.6",
        id="callouts-2",
        notes="callout.lua is carried without patches",
        last_reviewed="2026-12-08",
    )
    row = Row(
        number=15481,
        title="Fix callout rendering",
        state="MERGED",
        merged_at="2026-12-08T12:34:56Z",
        merged_by="maintainer",
        merge_commit="0123456789abcdef",
        head_sha="abcdef0123456789",
        head_repo="quarto-dev/quarto-cli",
        labels=[],
        files=area.paths,
        file_status={area.paths[0]: "modified"},
        linked_issues=[],
        ci_green=True,
        areas=[area],
        tests=[
            DocResult(
                file="tests/docs/smoke-all/example.qmd",
                status="negative-only",
                failures=[],
                formats={"html": "negative-only"},
            )
        ],
        prerequisite="per-assertion test output",
        q2_issue="quarto-dev/q2#2000",
        q2_issue_kind="prerequisite",
        plan_digest="0123abcd",
    )
    return Report(
        version=1,
        created="2026-12-09T00:00:00Z",
        q2_version="2.0.51-nightly.20261209",
        q2_ref="888a7eab1",
        q2_bin=None,
        strand_source=None,
        rows={str(row.number): row},
    )


class ReportTests(unittest.TestCase):
    def test_round_trip_preserves_new_fields(self) -> None:
        report = make_report()

        loaded = Report.from_dict(report.to_dict())

        self.assertEqual(loaded.to_dict(), report.to_dict())
        row = loaded.rows["15481"]
        self.assertEqual(row.prerequisite, "per-assertion test output")
        self.assertEqual(row.areas[0].id, "callouts-2")
        self.assertEqual(row.areas[0].notes, "callout.lua is carried without patches")
        self.assertEqual(row.areas[0].last_reviewed, "2026-12-08")
        self.assertEqual(row.tests[0].status, "negative-only")
        self.assertEqual(row.tests[0].formats, {"html": "negative-only"})
        self.assertEqual(row.q2_issue_kind, "prerequisite")
        self.assertEqual(row.plan_digest, "0123abcd")

    def test_old_report_loads_with_defaults(self) -> None:
        data = make_report().to_dict()
        row_data = data["rows"]["15481"]
        area_data = row_data["areas"][0]
        for name in ("id", "notes", "last_reviewed"):
            del area_data[name]
        del row_data["prerequisite"]
        doc_data = row_data["tests"][0]
        del doc_data["status"]
        del doc_data["formats"]
        doc_data["passed"] = True

        loaded = Report.from_dict(data)

        row = loaded.rows["15481"]
        self.assertIsNone(row.prerequisite)
        self.assertEqual(row.areas[0].id, "callouts")
        self.assertIsNone(row.areas[0].notes)
        self.assertIsNone(row.areas[0].last_reviewed)
        self.assertEqual(row.tests[0].status, "legacy-passed")
        self.assertEqual(row.test_evidence, [])

    def test_old_failed_doc_loads_as_failed(self) -> None:
        data = make_report().to_dict()
        doc_data = data["rows"]["15481"]["tests"][0]
        del doc_data["status"]
        del doc_data["formats"]
        doc_data["passed"] = False
        loaded = Report.from_dict(data)
        self.assertEqual(loaded.rows["15481"].tests[0].status, "legacy-failed")

    def test_text_era_statuses_load_as_legacy(self) -> None:
        cases = [
            ("passed", "legacy-passed"),
            ("failed", "legacy-failed"),
            ("skipped", "legacy-skipped"),
            ("passed-or-skipped", "legacy-passed-or-skipped"),
            ("unreported", "legacy-unreported"),
            ("unavailable", "unavailable"),
        ]
        for status, expected in cases:
            with self.subTest(status=status):
                data = make_report().to_dict()
                doc_data = data["rows"]["15481"]["tests"][0]
                del doc_data["formats"]
                doc_data["status"] = status

                loaded = Report.from_dict(data)

                self.assertEqual(loaded.rows["15481"].tests[0].status, expected)
                self.assertEqual(loaded.rows["15481"].tests[0].formats, {})

    def test_formats_round_trip_unchanged(self) -> None:
        doc = DocResult(
            file="tests/docs/smoke-all/example.qmd",
            status="unsupported",
            failures=[],
            formats={"html": "positive-pass", "docx": "unsupported"},
        )

        self.assertEqual(DocResult.from_dict(doc.to_dict()), doc)


if __name__ == "__main__":
    unittest.main()
