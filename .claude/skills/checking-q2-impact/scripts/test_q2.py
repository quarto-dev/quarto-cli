from __future__ import annotations

import unittest

from q2 import project_root


class ProjectRootTests(unittest.TestCase):
    def test_parent_project_wins_over_doc_folder(self) -> None:
        projects = {"tests/docs/smoke-all/website/nav-landmark-labels"}
        root = project_root(
            "tests/docs/smoke-all/website/nav-landmark-labels/guide/advanced.qmd",
            projects.__contains__,
        )
        self.assertEqual(root, "tests/docs/smoke-all/website/nav-landmark-labels")

    def test_nearest_project_wins(self) -> None:
        projects = {
            "tests/docs/smoke-all/book",
            "tests/docs/smoke-all/book/inner",
        }
        root = project_root(
            "tests/docs/smoke-all/book/inner/chapter.qmd", projects.__contains__
        )
        self.assertEqual(root, "tests/docs/smoke-all/book/inner")

    def test_without_project_uses_doc_folder(self) -> None:
        checked: list[str] = []

        def has_project(directory: str) -> bool:
            checked.append(directory)
            return False

        root = project_root("tests/docs/smoke-all/typst/callout.qmd", has_project)
        self.assertEqual(root, "tests/docs/smoke-all/typst")
        self.assertEqual(checked, ["tests/docs/smoke-all/typst"])


if __name__ == "__main__":
    unittest.main()
