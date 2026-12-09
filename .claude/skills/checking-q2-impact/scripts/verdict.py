"""Combine routing, test, and agent findings into one q2 impact verdict."""

from __future__ import annotations

from report import SEVERITY, Row
from smoke_step import smoke_verdict


def combine(row: Row) -> tuple[str, list[str]]:
    """Fold area and test statuses, keeping the most severe result."""
    test_status, reasons, evidence = smoke_verdict(row)
    row.evidence = evidence
    statuses = [status for status in [test_status] if status != "needs-check"]

    for area in row.areas:
        status = area.status
        if status == "needs-check":
            status = "unclear"
            reason = f"{area.area}: {area.reason}"
            if reason not in reasons:
                reasons.append(reason)
        statuses.append(status)

    if not statuses:
        statuses.append("unclear")
    verdict = min(statuses, key=SEVERITY.index)
    return verdict, reasons


def resolve_areas(
    row: Row, status: str, areas: list[str] | None, evidence: list[str]
) -> Row:
    """Resolve only the named needs-check areas with agent evidence."""
    if status not in {"gap", "handled", "unclear"}:
        raise ValueError("agent status must be gap, handled, or unclear")
    first_line = evidence[0].strip().partition("\n")[0].strip() if evidence else ""
    if not first_line:
        raise ValueError("at least one non-empty evidence line is required")

    needs_check = [area for area in row.areas if area.status == "needs-check"]
    if areas is None:
        if len(needs_check) != 1:
            raise ValueError(
                "--area is required unless exactly one area is needs-check"
            )
        selected = needs_check
    else:
        requested = set(areas)
        selected = [area for area in needs_check if area.area in requested]
        missing = requested - {area.area for area in selected}
        if missing:
            raise ValueError(
                "no needs-check area named " + ", ".join(sorted(missing))
            )

    for area in selected:
        area.status = status
        area.reason = f"agent: {first_line}"
    row.evidence.extend(evidence)
    return row
