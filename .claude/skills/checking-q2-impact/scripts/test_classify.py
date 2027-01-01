from __future__ import annotations

import json
import unittest
from dataclasses import replace
from pathlib import Path

from classify import (
    Rule,
    classify_row,
    load_routing,
    match_rule,
    smoke_docs,
    vendored_assets,
)
from select_prs import build_row

FIXTURES = Path(__file__).parent / "fixtures"
ROUTING = Path(__file__).with_name("routing.json")


class ClassifyTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        with (FIXTURES / "pr-15481.json").open(encoding="utf-8") as stream:
            cls.pr = json.load(stream)
        with (FIXTURES / "pr-15481-files.json").open(encoding="utf-8") as stream:
            cls.files = json.load(stream)
        cls.row = build_row(cls.pr, cls.files)
        cls.rules = load_routing(str(ROUTING))
        cls.toml_text = (FIXTURES / "vendored-888a7eab1.toml").read_text(
            encoding="utf-8"
        )
        cls.assets = vendored_assets(cls.toml_text)

    def row_with(self, paths: list[str]):
        return replace(
            self.row,
            files=paths,
            file_status={path: "modified" for path in paths},
            areas=[],
            smoke_docs=[],
        )

    def classify(self, paths: list[str], assets=None):
        if assets is None:
            assets = self.assets
        facts = {
            ("v1.11.6", self.row.merge_commit): False,
        }
        return classify_row(
            self.row_with(paths),
            self.rules,
            assets,
            lambda ref, sha: facts[(ref, sha)],
        )

    def test_vendored_assets_from_real_registry(self) -> None:
        self.assertEqual(len(self.assets), 17)
        pandoc = next(asset for asset in self.assets if asset.id == "pandoc-filters")
        self.assertEqual(pandoc.ref, "v1.11.6")
        self.assertIn("src/resources/filters", pandoc.upstream_paths)
        self.assertEqual(pandoc.last_reviewed, "2026-10-21")
        self.assertIn("Ours vs. pinned", pandoc.notes)
        for asset_id in ("algolia-autocomplete", "videojs"):
            asset = next(asset for asset in self.assets if asset.id == asset_id)
            self.assertEqual(asset.upstream_paths, [])

    def test_vendored_asset_requires_version(self) -> None:
        invalid = self.toml_text.replace('version = "v1.11.6"', "", 1)
        with self.assertRaises(ValueError):
            vendored_assets(invalid)

    def test_vendored_asset_requires_path_list(self) -> None:
        invalid = """
[[asset]]
id = "invalid"
group = "quarto-cli"
version = "v1.11.6"
upstream = { paths = "x" }
"""
        with self.assertRaises(ValueError):
            vendored_assets(invalid)

    def test_most_specific_asset_covers_pagebreak(self) -> None:
        path = "src/resources/filters/rmarkdown/pagebreak.lua"
        areas = self.classify([path])
        vendored = next(area for area in areas if area.q2 == "vendored")
        self.assertEqual(vendored.asset, "quarto-builtin-extensions")
        self.assertNotEqual(vendored.asset, "pandoc-filters")

    def test_unmapped_path_carries_covering_asset_and_note(self) -> None:
        path = "src/resources/projects/website/listing/quarto-listing.scss"
        areas = self.classify([path])
        self.assertEqual(len(areas), 1)
        area = areas[0]
        asset = next(
            asset for asset in self.assets if asset.id == "bootstrap-quarto-layer"
        )
        self.assertEqual(area.area, "unmapped")
        self.assertEqual(area.status, "needs-check")
        self.assertEqual(area.asset, "bootstrap-quarto-layer")
        self.assertEqual(area.asset_ref, "v1.11.6")
        self.assertEqual(area.notes, asset.notes)
        self.assertEqual(area.last_reviewed, "2026-10-21")
        self.assertIn("bootstrap-quarto-layer", area.reason)

    def test_contained_pin_needs_check_with_registry_note(self) -> None:
        path = "src/resources/filters/customnodes/callout.lua"
        areas = classify_row(
            self.row_with([path]),
            self.rules,
            self.assets,
            lambda ref, sha: True,
        )
        vendored = next(area for area in areas if area.q2 == "vendored")
        asset = next(asset for asset in self.assets if asset.id == "pandoc-filters")
        self.assertEqual(vendored.status, "needs-check")
        self.assertEqual(
            vendored.reason,
            "merge in pandoc-filters@v1.11.6; registry note decides "
            "(last_reviewed 2026-10-21)",
        )
        self.assertEqual(vendored.notes, asset.notes)
        self.assertEqual(vendored.last_reviewed, "2026-10-21")

    def test_unmapped_area_ids_are_unique_in_path_order(self) -> None:
        paths = ["foo/bar.txt", "foo/baz.txt"]
        areas = self.classify(paths)
        self.assertEqual(len(areas), 2)
        self.assertEqual([area.id for area in areas], ["unmapped-1", "unmapped-2"])
        self.assertEqual([area.paths for area in areas], [[path] for path in paths])

    def test_callout_has_vendored_and_native_areas(self) -> None:
        path = "src/resources/filters/customnodes/callout.lua"
        areas = self.classify([path])
        self.assertEqual(len(areas), 2)
        vendored = next(area for area in areas if area.q2 == "vendored")
        self.assertEqual(vendored.status, "pending-revendor")
        self.assertEqual(vendored.asset, "pandoc-filters")
        self.assertEqual(vendored.asset_ref, "v1.11.6")
        self.assertEqual(vendored.paths, [path])
        native = next(area for area in areas if area.q2 == "rust")
        self.assertEqual(native.formats, "native")
        self.assertEqual(native.status, "needs-check")
        self.assertEqual(native.paths, [path])

    def test_pdf_template_fix_15154_waits_for_revendor(self) -> None:
        areas = self.classify(
            ["news/changelog-1.11.md", "src/resources/formats/pdf/pandoc/template.tex"]
        )
        self.assertEqual(
            [a.status for a in areas], ["not-applicable", "pending-revendor"]
        )
        self.assertEqual(areas[1].asset, "pandoc-filters")
        self.assertEqual(areas[1].formats, "hybrid")

    def test_tex_filters_and_beamer_use_the_hybrid_pin(self) -> None:
        paths = [
            "src/resources/formats/beamer/pandoc/template.tex",
            "src/resources/filters/layout/latex.lua",
            "src/resources/filters/quarto-post/pdf-images.lua",
        ]
        areas = self.classify(paths)
        self.assertEqual(sorted(p for a in areas for p in a.paths), sorted(paths))
        self.assertEqual(
            {(a.asset, a.formats, a.status) for a in areas},
            {("pandoc-filters", "hybrid", "pending-revendor")},
        )

    def test_latexdiv_also_needs_a_native_check(self) -> None:
        # latexdiv.lua strips latex attributes from non-LaTeX output too.
        rule = match_rule("src/resources/filters/quarto-post/latexdiv.lua", self.rules)
        self.assertIsNotNone(rule)
        self.assertEqual((rule.q2, rule.formats), ("vendored", "all"))

    def test_latexmk_requires_a_rust_check(self) -> None:
        (area,) = self.classify(["src/command/render/latexmk/pdf.ts"])
        self.assertEqual(
            (area.q2, area.formats, area.status), ("rust", "hybrid", "needs-check")
        )

    def test_tex_reference_copies_are_not_vendored(self) -> None:
        paths = [
            "src/resources/formats/pdf/pandoc/latex.template",
            "src/resources/formats/pdf/pandoc/latex.common",
            "src/resources/formats/beamer/pandoc/beamer.template",
            "src/resources/formats/beamer/pandoc/latex.common",
        ]
        areas = self.classify(paths)
        self.assertEqual({a.status for a in areas}, {"not-applicable"})

    def test_hybrid_paths_have_no_native_area(self) -> None:
        paths = [
            "src/resources/filters/layout/typst.lua",
            "src/resources/filters/modules/typst.lua",
            "src/resources/formats/typst/pandoc/quarto/definitions.typ",
        ]
        areas = self.classify(paths)
        self.assertTrue(areas)
        self.assertEqual({area.status for area in areas}, {"pending-revendor"})
        self.assertEqual({area.q2 for area in areas}, {"vendored"})
        self.assertEqual({area.formats for area in areas}, {"hybrid"})
        self.assertEqual(
            sorted(path for area in areas for path in area.paths), sorted(paths)
        )
        typst_filters = next(area for area in areas if area.area == "typst-filters")
        self.assertEqual(typst_filters.paths, paths[:2])

    def test_news_is_not_applicable(self) -> None:
        areas = self.classify(["news/changelog-1.12.md"])
        self.assertEqual(len(areas), 1)
        self.assertEqual(areas[0].status, "not-applicable")

    def test_real_pr_has_six_smoke_docs(self) -> None:
        docs = smoke_docs(self.row.file_status)
        self.assertEqual(len(docs), 6)
        removed = dict(self.row.file_status)
        removed[docs[0]] = "removed"
        self.assertNotIn(docs[0], smoke_docs(removed))

    def test_only_skip_paths_produce_not_applicable_areas(self) -> None:
        areas = self.classify([".github/workflows/x.yml", "src/deno_ral/fs.ts"])
        self.assertTrue(areas)
        self.assertEqual({area.status for area in areas}, {"not-applicable"})

    def test_uncovered_vendorable_path_needs_check(self) -> None:
        path = "src/resources/filters/x.lua"
        areas = self.classify([path], assets=[])
        vendored = next(area for area in areas if area.q2 == "vendored")
        self.assertEqual(vendored.status, "needs-check")
        self.assertIn("no q2 vendored asset covers", vendored.reason)
        self.assertIn(path, vendored.reason)

    def test_unmatched_path_needs_check(self) -> None:
        areas = self.classify(["foo/bar.txt"])
        self.assertEqual(len(areas), 1)
        self.assertEqual(areas[0].area, "unmapped")
        self.assertEqual(areas[0].status, "needs-check")
        self.assertEqual(areas[0].reason, "no routing rule for foo/bar.txt")

    def test_first_matching_rule_wins(self) -> None:
        typst = match_rule("src/resources/filters/layout/typst.lua", self.rules)
        self.assertIsNotNone(typst)
        self.assertEqual(typst.formats, "hybrid")
        callout = match_rule(
            "src/resources/filters/customnodes/callout.lua", self.rules
        )
        self.assertIsNotNone(callout)
        self.assertEqual(callout.formats, "all")
        self.assertIsNone(
            match_rule("src/resources/formats/html/x.js", self.rules)
        )

    def test_single_star_does_not_cross_path_separator(self) -> None:
        rules = [Rule("src/*/file.txt", "one", "rust", "all")]
        self.assertIsNotNone(match_rule("src/core/file.txt", rules))
        self.assertIsNone(match_rule("src/core/nested/file.txt", rules))

    def test_double_star_crosses_path_separators(self) -> None:
        rules = [Rule("src/**/file.txt", "many", "rust", "all")]
        self.assertIsNotNone(match_rule("src/core/nested/file.txt", rules))
        lockfiles = [Rule("**/*.lock", "locks", "none", "none")]
        self.assertIsNotNone(match_rule("uv.lock", lockfiles))
        self.assertIsNotNone(match_rule("nested/uv.lock", lockfiles))


if __name__ == "__main__":
    unittest.main()
