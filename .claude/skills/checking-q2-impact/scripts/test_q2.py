from __future__ import annotations

import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

from q2 import archive_doc_dirs, project_root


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


@unittest.skipUnless(shutil.which("git"), "local fixture extraction needs Git")
class ArchiveDocDirsTests(unittest.TestCase):
    def test_extracts_only_selected_projects_at_the_merge_commit(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            checkout = Path(temp) / "checkout"
            checkout.mkdir()
            into = Path(temp) / "out"

            def git(*args: str) -> str:
                return subprocess.check_output(
                    ["git", *args], cwd=checkout, encoding="utf-8"
                ).strip()

            git("init", "-q")
            root = "tests/docs/smoke-all"
            project = f"{root}/site [one]"
            first = f"{project}/guide/page.qmd"
            second = f"{project}/other/page.qmd"
            standalone = f"{root}/standalone/doc.qmd"
            fixtures = {
                f"{project}/_quarto.yaml": b"project: {}\n",
                f"{project}/shared.png": b"\x89PNG\x00\xff",
                first: b"original\n",
                second: b"other\n",
                standalone: b"standalone\n",
                f"{root}/standalone/filter.lua": b"-- filter\n",
            }
            unrelated = f"{root}/site o/other.qmd"
            for name, data in {**fixtures, unrelated: b"unrelated"}.items():
                path = checkout / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(data)
            git("-c", "core.autocrlf=false", "add", "--", root)
            sha = git(
                "-c", "user.name=Test", "-c", "user.email=test@example.org",
                "commit-tree", git("write-tree"), "-m", "fixtures",
            )
            (checkout / first).write_bytes(b"working tree")
            (checkout / project / "_quarto.yaml").unlink()

            extracted = archive_doc_dirs(
                sha, [first, second, standalone], str(into), checkout=checkout
            )
            self.assertTrue(extracted)
            actual = {
                path.relative_to(into).as_posix(): path.read_bytes()
                for path in into.rglob("*") if path.is_file()
            }
            self.assertEqual(actual, fixtures)

    def test_absent_commit_requests_github_fallback(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            subprocess.run(["git", "init", "-q"], cwd=temp, check=True)
            extracted = archive_doc_dirs(
                "a" * 40, ["tests/docs/smoke-all/typst/doc.qmd"], temp,
                checkout=Path(temp),
            )
            self.assertFalse(extracted)


if __name__ == "__main__":
    unittest.main()
