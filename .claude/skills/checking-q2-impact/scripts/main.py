# /// script
# requires-python = ">=3.11.4"
# ///
"""Command-line entry point for the q2 impact pipeline."""

from __future__ import annotations

import argparse
import importlib
from collections.abc import Sequence


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    subcommands = parser.add_subparsers(dest="command", required=True)

    select = subcommands.add_parser("select", help="select merged PRs")
    mode = select.add_mutually_exclusive_group()
    mode.add_argument("pr", type=int, nargs="?")
    mode.add_argument("--backlog", action="store_true")
    select.add_argument("--since")
    select.add_argument("--limit", type=int, default=20)
    select.add_argument("--recheck", action="store_true")
    select.add_argument("--report", required=True)
    select.add_argument("--q2")
    select.add_argument("--q2-ref")

    classify = subcommands.add_parser("classify", help="classify changed paths")
    classify.add_argument("--report", required=True)

    test = subcommands.add_parser("test", help="run smoke docs with q2")
    test.add_argument("--report", required=True)
    test.add_argument("--cache-dir")

    verdict = subcommands.add_parser("set-verdict", help="record agent findings")
    verdict.add_argument("--report", required=True)
    verdict.add_argument("--pr", type=int, required=True)
    verdict.add_argument(
        "--status", choices=["gap", "handled", "unclear"], required=True
    )
    verdict.add_argument("--area", action="append")
    verdict.add_argument("--evidence", action="append", required=True)
    verdict.add_argument("--prerequisite")

    record = subcommands.add_parser("record", help="plan or apply GitHub writes")
    record.add_argument("--report", required=True)
    record.add_argument("--apply", action="store_true")
    record.add_argument("--q2-checkout")
    record.add_argument("--file-anyway", type=int, action="append", default=[])

    summary = subcommands.add_parser("summary", help="summarize verdict labels")
    summary.add_argument("--since")
    summary.add_argument("--json", action="store_true")

    return parser


def main(argv: Sequence[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    modules = {
        "select": "select_prs",
        "classify": "classify",
        "test": "smoke_step",
        "set-verdict": "record",
        "record": "record",
        "summary": "summary",
    }
    module = importlib.import_module(modules[args.command])
    return module.cli(args)


if __name__ == "__main__":
    raise SystemExit(main())
