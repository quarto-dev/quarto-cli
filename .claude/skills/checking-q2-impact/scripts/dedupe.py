"""Build q2 dedupe queries and search a committed strand snapshot."""

from __future__ import annotations

import json
import re

from report import Row


_TRACKER_ID = re.compile(r"(?<![\w-])bd-(?:[a-z0-9]+-)*[a-z0-9]{8}(?![\w-])")


def dedupe_queries(row: Row) -> list[str]:
    queries = [
        f"<!-- quarto-cli-pr: {row.number} -->",
        f"quarto-cli#{row.number}",
        f"quarto-cli/pull/{row.number}",
    ]
    queries.extend(f"quarto-cli#{number}" for number in row.linked_issues)
    for line in row.evidence:
        queries.extend(_TRACKER_ID.findall(line))
    return list(dict.fromkeys(queries))


def _contains_query(text: str, query: str) -> bool:
    if query.startswith(("quarto-cli#", "quarto-cli/pull/")):
        return re.search(rf"{re.escape(query)}(?!\d)", text) is not None
    return query in text


def search_snapshot(jsonl: str, queries: list[str]) -> list[str]:
    """Return ids for strands containing any query, ignoring case."""
    folded = [query.casefold() for query in queries]
    matches: list[str] = []
    for line in jsonl.splitlines():
        if not line.strip():
            continue
        text = line.casefold()
        if any(_contains_query(text, query) for query in folded):
            matches.append(json.loads(line)["id"])
    return matches
