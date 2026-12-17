from __future__ import annotations

import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

from q2 import (
    Q2WithoutJson,
    archive_doc_dirs,
    default_cache_dir,
    project_root,
    require_json_support,
    run_call_test_json,
)


_NIGHTLY_VERSION = "2.0.54-nightly.20261216"
_NIGHTLY_BINARY = default_cache_dir() / _NIGHTLY_VERSION / (
    "q2.exe" if os.name == "nt" else "q2"
)


def _stop_message(build: str) -> str:
    return (
        f"q2 {build} has no 'call test --json'; run select with a new --report "
        "path to pin the current nightly, then recheck each agent verdict from "
        "the old report on that build before entering it with set-verdict."
    )


def _fake_q2(directory: Path, windows: str, posix: str) -> str:
    if os.name == "nt":
        path = directory / "q2.cmd"
        path.write_text(windows, encoding="utf-8")
    else:
        path = directory / "q2"
        path.write_text(posix, encoding="utf-8")
        path.chmod(0o755)
    return str(path)


def _old_q2(directory: Path) -> str:
    return _fake_q2(
        directory,
        """@echo off
if "%5"=="--json" (
    echo Error: File not found: --json
    exit /b 1
)
echo Error: Usage: quarto call test ^<file1.qmd^> [file2.qmd ...]
exit /b 1
""",
        """#!/bin/sh
if [ "$5" = "--json" ]; then
    echo 'Error: File not found: --json'
else
    echo 'Error: Usage: quarto call test <file1.qmd> [file2.qmd ...]'
fi
exit 1
""",
    )


class CallTestJsonTests(unittest.TestCase):
    def test_require_json_support_rejects_old_nightly_and_local_build(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            q2_bin = _old_q2(Path(temp))
            for build in ("2.0.51-nightly.20261209", "build 0123abc"):
                with self.subTest(build=build):
                    with self.assertRaises(Q2WithoutJson) as caught:
                        require_json_support(q2_bin, build)
                    self.assertEqual(str(caught.exception), _stop_message(build))

    def test_run_call_test_json_rejects_old_binary_and_removes_stale_report(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            q2_bin = _old_q2(root)
            report_path = root / "report.json"
            report_path.write_text('{"stale": true}', encoding="utf-8")

            with self.assertRaises(Q2WithoutJson) as caught:
                run_call_test_json(
                    q2_bin, temp, ["doc.qmd"], str(report_path), "2.0.51"
                )

            self.assertEqual(str(caught.exception), _stop_message("2.0.51"))
            self.assertFalse(report_path.exists())

    def test_run_call_test_json_requires_a_report(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            q2_bin = _fake_q2(
                root,
                "@echo off\nexit /b 0\n",
                "#!/bin/sh\nexit 0\n",
            )
            report_path = root / "missing.json"

            with self.assertRaises(RuntimeError) as caught:
                run_call_test_json(
                    q2_bin, temp, ["doc.qmd"], str(report_path), "nightly"
                )

            self.assertIn(str(report_path), str(caught.exception))

    def test_written_report_wins_over_old_binary_diagnostic(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            q2_bin = _fake_q2(
                root,
                """@echo off
> "%~6" echo {"version": 1, "files": []}
echo Error: File not found: --json
exit /b 1
""",
                """#!/bin/sh
printf '%s\\n' '{"version": 1, "files": []}' > "$6"
echo 'Error: File not found: --json'
exit 1
""",
            )
            report_path = root / "report.json"

            report = run_call_test_json(
                q2_bin, temp, ["doc.qmd"], str(report_path), "nightly"
            )

            self.assertEqual(report, {"version": 1, "files": []})

    @unittest.skipUnless(
        _NIGHTLY_BINARY.is_file(),
        f"nightly {_NIGHTLY_VERSION} is not in the default cache",
    )
    def test_cached_nightly_supports_json(self) -> None:
        require_json_support(str(_NIGHTLY_BINARY), _NIGHTLY_VERSION)
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            source = (
                Path(__file__).with_name("fixtures")
                / "call-test-json-docs"
                / "positive-fail.qmd"
            )
            shutil.copy2(source, root / source.name)
            report_path = root / "report.json"

            report = run_call_test_json(
                str(_NIGHTLY_BINARY),
                temp,
                [source.name],
                str(report_path),
                _NIGHTLY_VERSION,
            )

            self.assertEqual(report["version"], 1)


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
