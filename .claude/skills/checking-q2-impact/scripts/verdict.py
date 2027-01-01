"""Combine routing, test, and agent findings into one q2 impact verdict."""

from __future__ import annotations

from report import SEVERITY, Row
from smoke_step import smoke_evidence

# Area statuses the agent sets or still has to set; a bare --area name is
# ambiguous when it matches more than one of these.
_AGENT_STATUSES = {"needs-check", "gap", "handled", "unclear"}


def combine(row: Row) -> tuple[str, list[str]]:
    """Fold area statuses and rebuild the reasons from the current row state.

    Reasons name every area the agent decides or still has to decide. Test
    notes and the Quarto 1 CI hint are agent inputs, so they are listed only
    while an area is still needs-check.
    """
    test_notes, row.test_evidence = smoke_evidence(row)
    reasons: list[str] = []
    statuses: list[str] = []

    for area in row.areas:
        if area.status in _AGENT_STATUSES:
            reason = f"{area.area}: {area.reason}"
            if reason not in reasons:
                reasons.append(reason)
        statuses.append("unclear" if area.status == "needs-check" else area.status)

    if any(area.status == "needs-check" for area in row.areas):
        reasons.extend(note for note in test_notes if note not in reasons)
        reasons.append(f"Quarto 1 CI hint: {'green' if row.ci_green else 'not green'}")

    if not statuses:
        statuses.append("unclear")
    verdict = min(statuses, key=SEVERITY.index)
    return verdict, reasons


def resolve_areas(
    row: Row,
    status: str,
    areas: list[str] | None,
    evidence: list[str],
    prerequisite: str | None = None,
) -> Row:
    """Resolve only the named needs-check areas with agent evidence."""
    if status not in {"gap", "handled", "unclear"}:
        raise ValueError("agent status must be gap, handled, or unclear")
    if prerequisite is not None and status != "unclear":
        raise ValueError("--prerequisite requires --status unclear")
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
        selected = []
        missing = []
        for requested in areas:
            matches = [area for area in needs_check if area.id == requested]
            if not matches:
                matches = [
                    area for area in row.areas
                    if area.area == requested and area.status in _AGENT_STATUSES
                ]
                if len(matches) == 1 and matches[0].status != "needs-check":
                    matches = []
            if len(matches) > 1:
                details = "; ".join(
                    f"{area.id}: {', '.join(area.paths)}" for area in matches
                )
                raise ValueError(
                    f"--area {requested} is ambiguous; matching area ids and paths: "
                    f"{details}"
                )
            if not matches:
                missing.append(requested)
            elif matches[0] not in selected:
                selected.append(matches[0])
        if missing:
            raise ValueError(
                "no needs-check area named " + ", ".join(sorted(set(missing)))
            )

    reason = f"agent: {first_line}"
    if prerequisite is not None:
        row.prerequisite = prerequisite
        reason = f"blocked by missing q2 prerequisite: {prerequisite}"
    for area in selected:
        area.status = status
        area.reason = reason
    row.evidence.extend(evidence)
    return row
