"""Classify changed quarto-cli paths against q2 routing and vendored pins."""

from __future__ import annotations

import base64
import json
import re
import tomllib
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from gh import gh_json, gh_text
from report import Area, Row, read_report, write_report


@dataclass
class Rule:
    glob: str
    area: str
    q2: str
    formats: str


@dataclass
class Asset:
    id: str
    ref: str
    upstream_paths: list[str]
    notes: str | None = None
    last_reviewed: str | None = None


def load_routing(path: str) -> list[Rule]:
    with Path(path).open(encoding="utf-8") as stream:
        return [Rule(**item) for item in json.load(stream)]


def vendored_assets(toml_text: str) -> list[Asset]:
    data = tomllib.loads(toml_text)
    assets: list[Asset] = []
    for item in data.get("asset", []):
        if item.get("group") != "quarto-cli":
            continue
        ref = item.get("version")
        if not isinstance(ref, str) or not ref:
            raise ValueError(f"quarto-cli asset {item.get('id')!r} has no version")
        upstream = item.get("upstream") or {}
        paths = upstream.get("paths", [])
        if not isinstance(paths, list) or not all(
            isinstance(path, str) for path in paths
        ):
            raise ValueError(
                f"quarto-cli asset {item.get('id')!r} upstream.paths "
                "must be a list of strings"
            )
        assets.append(
            Asset(
                id=item["id"],
                ref=ref,
                upstream_paths=paths,
                notes=item.get("notes"),
                last_reviewed=item.get("last_reviewed"),
            )
        )
    return assets


def _glob_regex(pattern: str) -> re.Pattern[str]:
    parts: list[str] = []
    index = 0
    while index < len(pattern):
        if pattern.startswith("**/", index):
            parts.append("(?:.*/)?")
            index += 3
        elif pattern.startswith("**", index):
            parts.append(".*")
            index += 2
        elif pattern[index] == "*":
            parts.append("[^/]*")
            index += 1
        elif pattern[index] == "?":
            parts.append("[^/]")
            index += 1
        else:
            parts.append(re.escape(pattern[index]))
            index += 1
    return re.compile("".join(parts))


def match_rule(path: str, rules: list[Rule]) -> Rule | None:
    for rule in rules:
        if _glob_regex(rule.glob).fullmatch(path):
            return rule
    return None


def _path_prefix(path: str, prefix: str) -> bool:
    prefix = prefix.rstrip("/")
    return bool(prefix) and (path == prefix or path.startswith(prefix + "/"))


def _covering_asset(path: str, assets: list[Asset]) -> Asset | None:
    covering: Asset | None = None
    longest_prefix = -1
    for asset in assets:
        for prefix in asset.upstream_paths:
            prefix_length = len(prefix.rstrip("/"))
            if prefix_length > longest_prefix and _path_prefix(path, prefix):
                covering = asset
                longest_prefix = prefix_length
    return covering


def classify_row(
    row: Row,
    rules: list[Rule],
    assets: list[Asset],
    contained: Callable[[str, str], bool],
) -> list[Area]:
    grouped: dict[tuple[str, ...], Area] = {}

    def add(area: Area) -> None:
        key = (
            area.area,
            area.q2,
            area.formats,
            area.asset or "",
            area.asset_ref or "",
            area.status,
            area.reason,
        )
        if key in grouped:
            grouped[key].paths.extend(area.paths)
        else:
            grouped[key] = area

    for path in row.files:
        rule = match_rule(path, rules)
        if rule is None:
            asset = _covering_asset(path, assets)
            reason = f"no routing rule for {path}"
            if asset is not None:
                reason += f"; covered by {asset.id}@{asset.ref}"
            add(
                Area(
                    area="unmapped",
                    paths=[path],
                    q2="rust",
                    formats="all",
                    status="needs-check",
                    reason=reason,
                    asset=asset.id if asset is not None else None,
                    asset_ref=asset.ref if asset is not None else None,
                    notes=asset.notes if asset is not None else None,
                    last_reviewed=(
                        asset.last_reviewed if asset is not None else None
                    ),
                )
            )
            continue

        if rule.q2 == "none":
            add(
                Area(
                    area=rule.area,
                    paths=[path],
                    q2="none",
                    formats=rule.formats,
                    status="not-applicable",
                    reason="no q2 counterpart",
                )
            )
            continue

        if rule.q2 == "rust":
            add(
                Area(
                    area=rule.area,
                    paths=[path],
                    q2="rust",
                    formats=rule.formats,
                    status="needs-check",
                    reason="q2 reimplements this area in Rust",
                )
            )
            continue

        asset = _covering_asset(path, assets)
        if asset is None:
            add(
                Area(
                    area=rule.area,
                    paths=[path],
                    q2="vendored",
                    formats=rule.formats,
                    status="needs-check",
                    reason=f"no q2 vendored asset covers {path}",
                )
            )
        else:
            is_contained = contained(asset.ref, row.merge_commit)
            add(
                Area(
                    area=rule.area,
                    paths=[path],
                    q2="vendored",
                    formats=rule.formats,
                    status="needs-check" if is_contained else "pending-revendor",
                    reason=(
                        f"merge in {asset.id}@{asset.ref}; registry note decides "
                        f"(last_reviewed {asset.last_reviewed})"
                        if is_contained
                        else f"{asset.id} pinned at {asset.ref}"
                    ),
                    asset=asset.id,
                    asset_ref=asset.ref,
                    notes=asset.notes,
                    last_reviewed=asset.last_reviewed,
                )
            )

        if rule.formats == "all":
            add(
                Area(
                    area=rule.area,
                    paths=[path],
                    q2="rust",
                    formats="native",
                    status="needs-check",
                    reason="HTML/revealjs/dashboard render natively in q2",
                )
            )

    areas = list(grouped.values())
    name_counts = {
        name: sum(area.area == name for area in areas)
        for name in {area.area for area in areas}
    }
    name_indexes: dict[str, int] = {}
    for area in areas:
        if name_counts[area.area] == 1:
            area.id = area.area
        else:
            name_indexes[area.area] = name_indexes.get(area.area, 0) + 1
            area.id = f"{area.area}-{name_indexes[area.area]}"
    return areas


def smoke_docs(file_status: dict[str, str]) -> list[str]:
    pattern = _glob_regex("tests/docs/smoke-all/**/*.qmd")
    return [
        path
        for path, status in file_status.items()
        if status in {"added", "modified", "renamed"} and pattern.fullmatch(path)
    ]


def _fetch_vendored(ref: str) -> str:
    payload = gh_json(
        [
            "api",
            f"repos/quarto-dev/q2/contents/resources/vendored.toml?ref={ref}",
        ]
    )
    return base64.b64decode(payload["content"]).decode("utf-8")


def cli(args: Any) -> int:
    report = read_report(args.report)
    rules = load_routing(str(Path(__file__).with_name("routing.json")))
    assets = vendored_assets(_fetch_vendored(report.q2_ref))
    cache: dict[tuple[str, str], bool] = {}

    def contained(asset_ref: str, sha: str) -> bool:
        key = (asset_ref, sha)
        if key not in cache:
            status = gh_text(
                [
                    "api",
                    "repos/quarto-dev/quarto-cli/compare/"
                    f"{asset_ref}...{sha}",
                    "--jq",
                    ".status",
                ]
            ).strip()
            cache[key] = status in {"identical", "behind"}
        return cache[key]

    for row in report.rows.values():
        row.areas = classify_row(row, rules, assets, contained)
        row.smoke_docs = smoke_docs(row.file_status)

    write_report(args.report, report)
    print(args.report)
    return 0
