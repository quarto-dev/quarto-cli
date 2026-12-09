"""Build q2 dedupe queries and search a committed strand snapshot."""

from __future__ import annotations

import json

from report import Row


def dedupe_queries(row: Row) -> list[str]:
    queries = [
        f"<!-- quarto-cli-pr: {row.number} -->",
        f"quarto-cli#{row.number}",
        f"quarto-cli/pull/{row.number}",
    ]
    queries.extend(f"quarto-cli#{number}" for number in row.linked_issues)
    return list(dict.fromkeys(queries))


def search_snapshot(jsonl: str, queries: list[str]) -> list[str]:
    """Return ids for strands containing any query, ignoring case."""
    folded = [query.casefold() for query in queries]
    matches: list[str] = []
    for line in jsonl.splitlines():
        if not line.strip():
            continue
        text = line.casefold()
        if any(query in text for query in folded):
            matches.append(json.loads(line)["id"])
    return matches
