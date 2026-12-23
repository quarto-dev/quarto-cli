"""Small subprocess wrappers for read and write calls through the gh CLI."""

from __future__ import annotations

import json
import subprocess
from typing import Any


class GhError(RuntimeError):
    def __init__(self, returncode: int, stderr: str) -> None:
        self.returncode = returncode
        self.stderr = stderr
        super().__init__(stderr.strip() or f"gh exited with status {returncode}")


def gh_text(args: list[str]) -> str:
    result = subprocess.run(
        ["gh", *args],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        encoding="utf-8",
        check=False,
    )
    if result.returncode != 0:
        raise GhError(result.returncode, result.stderr)
    return result.stdout


def gh_bytes(args: list[str]) -> bytes:
    result = subprocess.run(
        ["gh", *args], stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=False
    )
    if result.returncode != 0:
        raise GhError(result.returncode, result.stderr.decode("utf-8", "replace"))
    return result.stdout


def gh_json(args: list[str]) -> Any:
    return json.loads(gh_text(args))
