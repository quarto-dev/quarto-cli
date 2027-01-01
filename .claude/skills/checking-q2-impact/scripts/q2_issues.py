"""Find the q2 issues this skill filed, and whether their fix reached a q2 build."""

from __future__ import annotations

import json
import re
from collections.abc import Callable
from dataclasses import dataclass

from gh import gh_text

Q2_REPO = "quarto-dev/q2"
TITLE_KINDS = {
    "Port from Quarto 1: ": "port",
    "Prerequisite for Quarto 1 port: ": "prerequisite",
}
MARKER = re.compile(r"<!-- quarto-cli-pr: (\d+) -->")
CONTAINED = {"ahead", "identical"}

SEARCH_QUERY = """
query($q: String!, $endCursor: String) {
  search(query: $q, type: ISSUE, first: 100, after: $endCursor) {
    pageInfo { hasNextPage endCursor }
    nodes {
      ... on Issue {
        number title state stateReason closedAt body
        closedByPullRequestsReferences(first: 5, includeClosedPrs: true) {
          nodes { mergeCommit { oid } }
        }
        timelineItems(itemTypes: [CLOSED_EVENT], last: 1) {
          nodes {
            ... on ClosedEvent {
              closer {
                __typename
                ... on Commit { oid }
                ... on PullRequest { mergeCommit { oid } }
              }
            }
          }
        }
      }
    }
  }
}
"""


@dataclass
class OwnIssue:
    number: int
    pr: int
    kind: str
    state: str
    state_reason: str | None
    closed_at: str | None
    fix_commit: str | None

    @property
    def ref(self) -> str:
        return f"{Q2_REPO}#{self.number}"

    @property
    def completed(self) -> bool:
        return self.state == "CLOSED" and self.state_reason == "COMPLETED"


def _fix_commit(node: dict) -> str | None:
    """The commit that closed the issue, else a merged PR that references it."""
    for event in (node.get("timelineItems") or {}).get("nodes") or []:
        closer = (event or {}).get("closer") or {}
        if closer.get("__typename") == "Commit" and closer.get("oid"):
            return closer["oid"]
        oid = (closer.get("mergeCommit") or {}).get("oid")
        if oid:
            return oid
    for pr in (node.get("closedByPullRequestsReferences") or {}).get("nodes") or []:
        oid = ((pr or {}).get("mergeCommit") or {}).get("oid")
        if oid:
            return oid
    return None


def parse_own_issues(nodes: list[dict]) -> list[OwnIssue]:
    """Issues titled with a skill prefix and carrying the PR marker."""
    issues = []
    for node in nodes:
        title = node.get("title") or ""
        kind = next(
            (kind for prefix, kind in TITLE_KINDS.items() if title.startswith(prefix)),
            None,
        )
        match = MARKER.search(node.get("body") or "")
        if kind is None or match is None:
            continue
        issues.append(
            OwnIssue(
                number=node["number"],
                pr=int(match.group(1)),
                kind=kind,
                state=node["state"],
                state_reason=node.get("stateReason"),
                closed_at=node.get("closedAt"),
                fix_commit=_fix_commit(node),
            )
        )
    return issues


def by_pr(issues: list[OwnIssue]) -> dict[int, list[OwnIssue]]:
    grouped: dict[int, list[OwnIssue]] = {}
    for issue in issues:
        grouped.setdefault(issue.pr, []).append(issue)
    return grouped


def _search_nodes(query: str) -> list[dict]:
    output = gh_text(
        [
            "api",
            "graphql",
            "--paginate",
            "--slurp",
            "-f",
            f"query={SEARCH_QUERY}",
            "-F",
            f"q={query}",
        ]
    )
    return [
        node
        for page in json.loads(output)
        for node in page["data"]["search"]["nodes"]
    ]


def fetch_own_issues() -> dict[int, list[OwnIssue]]:
    """Every skill-filed q2 issue, open or closed, keyed by quarto-cli PR."""
    nodes: dict[int, dict] = {}
    for prefix in TITLE_KINDS:
        query = f'repo:{Q2_REPO} is:issue in:title "{prefix.strip()}"'
        for node in _search_nodes(query):
            nodes[node["number"]] = node
    return by_pr(parse_own_issues(list(nodes.values())))


def compare_status(base: str, head: str) -> str:
    return gh_text(
        ["api", f"repos/{Q2_REPO}/compare/{base}...{head}", "--jq", ".status"]
    ).strip()


def fix_in_nightly(
    issue: OwnIssue,
    nightly_ref: str,
    published_at: str | None,
    *,
    compare: Callable[[str, str], str] = compare_status,
) -> bool:
    """Whether the q2 build at nightly_ref contains the issue's fix. Without a
    fix commit, compare the close time with the nightly's publish time; a local
    build has no publish time and counts as containing it."""
    if issue.fix_commit:
        return compare(issue.fix_commit, nightly_ref) in CONTAINED
    if published_at is None or issue.closed_at is None:
        return True
    return issue.closed_at <= published_at
