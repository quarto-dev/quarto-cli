"""Nightly q2 acquisition and repository document helpers."""

from __future__ import annotations

import hashlib
import json
import os
import platform
import shutil
import stat
import subprocess
import tarfile
import tempfile
import zipfile
from pathlib import Path, PurePosixPath
from typing import Any, Callable

from gh import GhError, gh_bytes, gh_json, gh_text


class DocUnavailable(RuntimeError):
    """A document or one of its sibling fixtures is absent at the merge commit."""


class Q2WithoutJson(RuntimeError):
    """The pinned q2 binary does not support JSON call-test reports."""


def default_cache_dir() -> Path:
    configured = os.environ.get("Q2_IMPACT_CACHE")
    if configured:
        return Path(configured)
    if platform.system() == "Windows":
        base = os.environ.get("LOCALAPPDATA")
        return Path(base) / "q2-impact" if base else Path.home() / "AppData" / "Local" / "q2-impact"
    base = os.environ.get("XDG_CACHE_HOME")
    return Path(base) / "q2-impact" if base else Path.home() / ".cache" / "q2-impact"


def _asset(version: str) -> tuple[str, str]:
    systems = {"Windows": "windows", "Linux": "linux", "Darwin": "darwin"}
    architectures = {
        "amd64": "amd64",
        "x86_64": "amd64",
        "arm64": "arm64",
        "aarch64": "arm64",
    }
    system = systems.get(platform.system())
    architecture = architectures.get(platform.machine().lower())
    if system is None or architecture is None:
        raise RuntimeError(
            f"unsupported q2 nightly platform: {platform.system()} {platform.machine()}"
        )
    extension = "zip" if system == "windows" else "tar.gz"
    return f"q2-{version}-{system}_{architecture}.{extension}", system


def _verify_version(binary: Path, version: str) -> None:
    result = subprocess.run(
        [str(binary), "--version"],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        encoding="utf-8",
        check=False,
    )
    actual = result.stdout.strip() or result.stderr.strip()
    if result.returncode != 0 or version not in actual:
        raise RuntimeError(
            f"q2 binary reports {actual!r}, not requested version {version}; "
            "run select with a new --report path to pin the current nightly, "
            "then re-enter agent verdicts with set-verdict"
        )


def ensure_nightly(version: str, cache_dir: str) -> str:
    """Download, checksum, cache, and verify the requested q2 nightly binary."""
    base = Path(cache_dir) if cache_dir else default_cache_dir()
    version_dir = base / version
    binary_name = "q2.exe" if platform.system() == "Windows" else "q2"
    binary = version_dir / binary_name
    if binary.exists():
        _verify_version(binary, version)
        return str(binary)

    asset, system = _asset(version)
    version_dir.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="download-", dir=version_dir) as temporary:
        temp = Path(temporary)
        try:
            gh_text(
                [
                    "release",
                    "download",
                    "nightly",
                    "--repo",
                    "quarto-dev/q2",
                    "--pattern",
                    asset,
                    "--pattern",
                    asset + ".sha256",
                    "--dir",
                    str(temp),
                ]
            )
        except GhError as error:
            raise RuntimeError(
                f"unable to download q2 {version}; run select with a new --report "
                "path to pin the current nightly, then re-enter agent verdicts "
                "with set-verdict"
            ) from error

        archive_path = temp / asset
        checksum_path = temp / (asset + ".sha256")
        expected = checksum_path.read_text(encoding="utf-8").split()[0]
        digest = hashlib.sha256()
        with archive_path.open("rb") as stream:
            for block in iter(lambda: stream.read(1024 * 1024), b""):
                digest.update(block)
        if digest.hexdigest() != expected:
            raise RuntimeError(f"checksum mismatch for {asset}")

        extracted = temp / "extracted"
        extracted.mkdir()
        if system == "windows":
            with zipfile.ZipFile(archive_path) as archive:
                archive.extractall(extracted)
        else:
            with tarfile.open(archive_path) as archive:
                archive.extractall(extracted, filter="data")

        candidates = [path for path in extracted.rglob(binary_name) if path.is_file()]
        if not candidates:
            raise RuntimeError(f"{asset} does not contain {binary_name}")
        shutil.copy2(candidates[0], binary)

    if system != "windows":
        binary.chmod(binary.stat().st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)
    _verify_version(binary, version)
    return str(binary)


def run_call_test(q2_bin: str, cwd: str, files: list[str]) -> str:
    result = subprocess.run(
        [q2_bin, "call", "test", "--color", "never", *files],
        cwd=cwd,
        # Quarto 1 CI is the baseline: CI=true makes q2 skip the docs that CI
        # skips with `_quarto.tests.run.ci: false`, as it already does for
        # `skip`, `os` and `not_os`.
        env={**os.environ, "CI": "true"},
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        encoding="utf-8",
        check=False,
    )
    if result.returncode not in {0, 1}:
        raise RuntimeError(f"q2 call test exited with status {result.returncode}:\n{result.stdout}")
    return result.stdout.replace("\r\n", "\n")


def require_json_support(q2_bin: str, build: str) -> None:
    result = subprocess.run(
        [q2_bin, "call", "test"],
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        encoding="utf-8",
        check=False,
    )
    if "[--json <report.json>]" not in result.stdout:
        raise Q2WithoutJson(
            f"q2 {build} has no 'call test --json'. Run select with a new --report "
            "path to pin the current nightly, then re-enter agent verdicts from "
            "the old report with set-verdict."
        )


def run_call_test_json(
    q2_bin: str,
    cwd: str,
    files: list[str],
    report_path: str,
    build: str,
) -> dict:
    path = Path(report_path)
    path.unlink(missing_ok=True)
    result = subprocess.run(
        [
            q2_bin,
            "call",
            "test",
            "--color",
            "never",
            "--json",
            report_path,
            *files,
        ],
        cwd=cwd,
        # Quarto 1 CI is the baseline: CI=true makes q2 skip the docs that CI
        # skips with `_quarto.tests.run.ci: false`, as it already does for
        # `skip`, `os` and `not_os`.
        env={**os.environ, "CI": "true"},
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        encoding="utf-8",
        check=False,
    )
    if result.returncode not in {0, 1}:
        raise RuntimeError(
            f"q2 call test exited with status {result.returncode}:\n{result.stdout}"
        )
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))
    if result.returncode == 1 and "File not found: --json" in result.stdout:
        raise Q2WithoutJson(
            f"q2 {build} has no 'call test --json'. Run select with a new --report "
            "path to pin the current nightly, then re-enter agent verdicts from "
            "the old report with set-verdict."
        )
    raise RuntimeError(
        f"q2 call test did not write report {report_path}:\n{result.stdout}"
    )


def _is_missing(error: GhError) -> bool:
    return "HTTP 404" in error.stderr or "Not Found" in error.stderr


def _list_directory(repo: str, sha: str, directory: str) -> list[dict[str, Any]]:
    endpoint = f"repos/{repo}/contents/{directory}?ref={sha}"
    try:
        items = gh_json(["api", endpoint])
    except GhError as error:
        if _is_missing(error):
            raise DocUnavailable(directory) from error
        raise
    if not isinstance(items, list):
        raise RuntimeError(f"expected a directory listing for {directory}")
    return items


def _fetch_directory(repo: str, sha: str, directory: str, into: str) -> None:
    for item in _list_directory(repo, sha, directory):
        item_path = PurePosixPath(item["path"])
        if item_path.is_absolute() or ".." in item_path.parts:
            raise RuntimeError(f"unsafe repository path: {item_path}")
        if item["type"] == "dir":
            _fetch_directory(repo, sha, str(item_path), into)
            continue
        if item["type"] != "file":
            continue
        # The raw media type returns the bytes of files of any size; the JSON
        # form carries no content for files over 1 MB.
        try:
            content = gh_bytes(
                [
                    "api",
                    "-H",
                    "Accept: application/vnd.github.raw",
                    f"repos/{repo}/contents/{item_path}?ref={sha}",
                ]
            )
        except GhError as error:
            if _is_missing(error):
                raise DocUnavailable(str(item_path)) from error
            raise
        destination = Path(into).joinpath(*item_path.parts)
        destination.parent.mkdir(parents=True, exist_ok=True)
        destination.write_bytes(content)


# Resolve from .claude/skills/checking-q2-impact/scripts, not the caller's cwd.
_CHECKOUT = Path(__file__).resolve().parents[4]
_SMOKE_ROOT = PurePosixPath("tests/docs/smoke-all")
_PROJECT_FILES = {"_quarto.yml", "_quarto.yaml"}


def project_root(doc_path: str, has_project: Callable[[str], bool]) -> str:
    """Nearest folder from the doc's up to (not including) smoke-all that holds
    a Quarto project file; the doc's own folder when none does."""
    directory = PurePosixPath(doc_path).parent
    candidate = directory
    while _SMOKE_ROOT in candidate.parents:
        if has_project(str(candidate)):
            return str(candidate)
        candidate = candidate.parent
    return str(directory)


def archive_doc_dirs(
    sha: str, docs: list[str], into: str, *, checkout: Path = _CHECKOUT
) -> bool:
    """Extract all fixture roots from the merge commit, or return False to use GitHub."""
    if len(sha) != 40 or any(c not in "0123456789abcdefABCDEF" for c in sha):
        raise ValueError("expected a full merge commit SHA")

    # Discover projects at the same revision as the docs, not in the working tree.
    git = ["git", "--literal-pathspecs", "-c", "core.autocrlf=false"]
    try:
        listing = subprocess.run(
            [*git, "ls-tree", "-r", "-z", "--name-only", sha, "--", str(_SMOKE_ROOT)],
            cwd=checkout, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True,
        )
    except (FileNotFoundError, subprocess.CalledProcessError):
        return False
    files = set(listing.stdout.decode("utf-8", "surrogateescape").split("\0"))

    def has_project(directory: str) -> bool:
        return any(f"{directory}/{name}" in files for name in _PROJECT_FILES)

    roots = {project_root(doc, has_project) for doc in docs if doc in files}
    if not roots:
        return True
    with tempfile.TemporaryFile() as stream:
        result = subprocess.run(
            [*git, "archive", "--format=tar", sha, "--", *sorted(roots)],
            cwd=checkout, stdout=stream, stderr=subprocess.PIPE,
        )
        if result.returncode != 0:
            return False
        stream.seek(0)
        with tarfile.open(fileobj=stream, mode="r:") as archive:
            for member in archive:
                if member.isfile():
                    archive.extract(member, into, filter="data")
    return True


def fetch_doc_dir(
    repo: str, sha: str, doc_path: str, into: str, fetched: set[str]
) -> None:
    """GitHub fallback for a merge commit not available locally."""

    def has_project(directory: str) -> bool:
        return any(
            item["type"] == "file" and item["name"] in _PROJECT_FILES
            for item in _list_directory(repo, sha, directory)
        )

    root = project_root(doc_path, has_project)
    if root not in fetched:
        _fetch_directory(repo, sha, root, into)
        fetched.add(root)
