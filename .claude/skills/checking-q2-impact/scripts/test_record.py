from __future__ import annotations

import contextlib
import io
import os
import tempfile
import unittest
from pathlib import Path

from record import (
    _execute,
    _write_draft,
    closed_issue_warning,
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
from report import Area, Report, Row, read_report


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


Q2_REF = "888a7eab1"

BODY = """quarto-dev/quarto-cli#15481 (Fix typeless Lua callouts) changed Quarto 1 so that a typeless callout renders. q2 still fails.

## Expected behavior

A `quarto.Callout()` with no type renders as a plain callout.

## Reproduce

```markdown
::: {.callout}
Body.
:::
```

- Quarto 1 (quarto-dev/quarto-cli@0af78e312): renders.
- q2 2.0.51-nightly.20261209: fails.

## Where in q2

- `crates/quarto-core/src/transforms/callout.rs:320` (at 888a7eab1)

## Test in Quarto 1

`tests/docs/smoke-all/callouts/typeless.qmd`"""

MARKER = "<!-- quarto-cli-pr: 15481 -->"


def plan(row: Row, **changes: object):
    values = {
        "q2_gap_label": "from-quarto-1",
        "q2_label_exists": True,
        "missing_labels": [],
        "issue_body": BODY,
        "q2_ref": Q2_REF,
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
        self.assertIn("## Expected behavior", issue.body or "")
        self.assertNotIn("## Routing", issue.body or "")
        self.assertTrue((issue.body or "").endswith("<!-- quarto-cli-pr: 15481 -->"))
        self.assertEqual(writes[1].labels, ["q2-impact:unclear"])
        self.assertEqual(row.action, "file-prerequisite")

    def test_issue_body_is_the_agent_text_and_the_marker(self) -> None:
        body = plan(make_row("gap"))[0].body
        self.assertEqual(body, BODY + "\n\n" + MARKER)

    def test_issue_body_ignores_surrounding_whitespace_and_crlf(self) -> None:
        text = "\n" + BODY.replace("\n", "\r\n") + "\r\n\r\n"
        self.assertEqual(plan(make_row("gap"), issue_body=text)[0].body, BODY + "\n\n" + MARKER)

    def test_plural_tests_heading_is_accepted(self) -> None:
        text = BODY.replace("## Test in Quarto 1", "## Tests in Quarto 1")
        self.assertIn("## Tests in Quarto 1", plan(make_row("gap"), issue_body=text)[0].body or "")

    def test_missing_issue_body_is_refused(self) -> None:
        with self.assertRaisesRegex(ValueError, r"issue-body/15481\.md"):
            plan(make_row("gap"), issue_body=None)

    def test_issue_body_needs_the_pr_reference_first(self) -> None:
        text = "q2 still fails.\n\n" + BODY
        with self.assertRaisesRegex(ValueError, r"quarto-dev/quarto-cli#15481"):
            plan(make_row("gap"), issue_body=text)

    def test_issue_body_needs_every_section(self) -> None:
        for heading in [
            "## Expected behavior",
            "## Reproduce",
            "## Where in q2",
            "## Test in Quarto 1",
        ]:
            with self.subTest(heading=heading):
                text = BODY.replace(heading, "## Other")
                with self.assertRaisesRegex(ValueError, heading.removeprefix("## ")):
                    plan(make_row("gap"), issue_body=text)

    def test_issue_body_needs_the_exact_pr_number(self) -> None:
        text = BODY.replace("quarto-cli#15481 ", "quarto-cli#154810 ", 1)
        with self.assertRaisesRegex(ValueError, r"quarto-dev/quarto-cli#15481\b"):
            plan(make_row("gap"), issue_body=text)

    def test_heading_inside_a_fenced_repro_is_not_a_section(self) -> None:
        text = BODY.replace("## Expected behavior", "## Other").replace(
            "::: {.callout}", "## Expected behavior\n\n::: {.callout}"
        )
        with self.assertRaisesRegex(ValueError, "Expected behavior"):
            plan(make_row("gap"), issue_body=text)

    def test_issue_body_needs_the_pinned_q2_ref(self) -> None:
        with self.assertRaisesRegex(ValueError, Q2_REF):
            plan(make_row("gap"), issue_body=BODY.replace(Q2_REF, "main"))

    def test_issue_body_needs_the_merge_commit(self) -> None:
        text = BODY.replace("0af78e312", "05a0dc9eb")
        with self.assertRaisesRegex(ValueError, "0af78e312"):
            plan(make_row("gap"), issue_body=text)

    def test_issue_body_accepts_a_short_merge_commit(self) -> None:
        plan(make_row("gap"), issue_body=BODY.replace("0af78e312", "0af78e3"))

    def test_issue_body_refuses_short_quarto_cli_references(self) -> None:
        text = BODY + "\n\nSee quarto-cli#15401."
        with self.assertRaisesRegex(ValueError, r"quarto-cli#15401"):
            plan(make_row("gap"), issue_body=text)

    def test_linked_row_needs_no_issue_body(self) -> None:
        row = make_row("gap", existing=["quarto-dev/q2#1485"])
        self.assertEqual([w.kind for w in plan(row, issue_body=None)], ["label-add"])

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
        self.assertEqual(
            [write.kind for write in writes], ["issue-draft", "label-add"]
        )
        self.assertEqual(writes[1].labels, ["q2-impact:unclear"])
        self.assertEqual(row.action, "link-existing")

    def test_linked_gap_gets_a_conditional_draft(self) -> None:
        row = make_row("gap", existing=["quarto-dev/q2#1485", "strand:bd-hj1ehfn8"])
        writes = plan(row)
        draft = writes[0]
        self.assertEqual(draft.kind, "issue-draft")
        self.assertEqual(draft.repo, "quarto-dev/q2")
        self.assertEqual(
            draft.title, "Port from Quarto 1: Fix typeless Lua callouts and Typst callout titles"
        )
        self.assertTrue(draft.body.startswith("Conditional draft"))
        self.assertIn("quarto-dev/q2#1485", draft.body.splitlines()[0])
        self.assertIn("strand:bd-hj1ehfn8", draft.body.splitlines()[0])
        self.assertTrue(draft.body.rstrip().endswith(MARKER))

    def test_conditional_draft_is_written_but_never_executed(self) -> None:
        row = make_row("unclear", prerequisite="citation elements", existing=["quarto-dev/q2#1485"])
        writes = plan(row)
        with tempfile.TemporaryDirectory() as folder:
            path = _write_draft(str(Path(folder) / "report.json"), row, writes)
            self.assertIsNotNone(path)
            self.assertIn("Conditional draft", path.read_text(encoding="utf-8"))
        self.assertIsNone(_execute(writes[0]))

    def test_linked_row_without_issue_body_warns_it_has_no_draft(self) -> None:
        row = make_row("gap", existing=["quarto-dev/q2#1485"])
        with contextlib.redirect_stderr(io.StringIO()) as stderr:
            writes = plan(row, issue_body=None)
        self.assertEqual([write.kind for write in writes], ["label-add"])
        self.assertIn("issue-body/15481.md", stderr.getvalue())

    def test_linked_row_with_invalid_issue_body_warns_instead_of_failing(self) -> None:
        row = make_row("gap", existing=["quarto-dev/q2#1485"])
        invalid = BODY.replace("## Where in q2", "## Elsewhere")
        with contextlib.redirect_stderr(io.StringIO()) as stderr:
            writes = plan(row, issue_body=invalid)
        self.assertEqual([write.kind for write in writes], ["label-add"])
        self.assertIn("Where in q2", stderr.getvalue())

    def test_filed_row_with_invalid_issue_body_still_fails(self) -> None:
        with self.assertRaises(ValueError):
            plan(make_row("gap"), issue_body=BODY.replace("## Where in q2", "## Elsewhere"))

    def test_own_issue_gets_no_conditional_draft(self) -> None:
        row = make_row("gap", existing=["quarto-dev/q2#1485"])
        writes = plan(row, own_issue="quarto-dev/q2#1485")
        self.assertEqual([write.kind for write in writes], ["label-add"])

    def test_file_anyway_replaces_the_conditional_draft(self) -> None:
        row = make_row("gap", existing=["quarto-dev/q2#1485"])
        writes = plan(row, file_anyway=True)
        self.assertEqual(writes[0].kind, "issue-create")
        self.assertFalse(writes[0].body.startswith("Conditional draft"))

    def test_issue_body_hides_local_home_and_temp_paths(self) -> None:
        home = str(Path.home())
        temp = tempfile.gettempdir()
        text = BODY + (
            f"\n\nq2 render {temp}{os.sep}q2-impact-pr-1{os.sep}doc.qmd failed"
            f"\nrepro in {home.replace(os.sep, '/')}/scratch/doc.qmd"
            f"\nagent: compared {home}{os.sep}out.html"
        )
        issue = next(
            w for w in plan(make_row("gap"), issue_body=text) if w.kind == "issue-create"
        )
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
        self.assertEqual(
            [write.kind for write in writes], ["issue-draft", "label-add"]
        )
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
        self.assertEqual(plan(row)[0].kind, "issue-draft")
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
        text = BODY.replace("still fails", "fails differently")
        self.assertNotEqual(plan_digest(row, plan(row, issue_body=text)), approved)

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

    def test_closed_own_issue_warns_when_verdict_still_needs_it(self) -> None:
        row = make_row("gap", q2_issue="quarto-dev/q2#1600", q2_issue_kind="port")
        plan_writes(row, q2_gap_label="from-quarto-1", q2_label_exists=True,
                    missing_labels=[])
        self.assertEqual(row.action, "link-existing")
        self.assertEqual(
            closed_issue_warning(row, "CLOSED", "COMPLETED"),
            "warning: quarto-dev/q2#1600 is closed (completed) but the verdict is "
            "still gap; ask the user whether to reopen it",
        )
        self.assertIsNone(closed_issue_warning(row, "OPEN", None))

        prerequisite = make_row(
            "unclear",
            prerequisite="citation elements",
            q2_issue="quarto-dev/q2#1616",
            q2_issue_kind="prerequisite",
        )
        plan_writes(prerequisite, q2_gap_label="from-quarto-1",
                    q2_label_exists=True, missing_labels=[])
        self.assertEqual(
            closed_issue_warning(prerequisite, "CLOSED", "NOT_PLANNED"),
            "warning: quarto-dev/q2#1616 is closed (not planned) but the verdict is "
            "still unclear; ask the user whether to reopen it",
        )

    def test_closed_issue_of_another_kind_does_not_warn(self) -> None:
        row = make_row("handled", q2_issue="quarto-dev/q2#1600", q2_issue_kind="port")
        plan_writes(row, q2_gap_label="from-quarto-1", q2_label_exists=True,
                    missing_labels=[])
        self.assertIsNone(closed_issue_warning(row, "CLOSED", "COMPLETED"))


if __name__ == "__main__":
    unittest.main()
