"""JSON report model shared by the q2 impact pipeline steps."""

from __future__ import annotations

import json
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any, Literal

Verdict = Literal["gap", "unclear", "pending-revendor", "handled", "not-applicable"]
FormatClass = Literal["native", "hybrid", "all", "none"]
SEVERITY: list[str] = [
    "gap",
    "unclear",
    "pending-revendor",
    "handled",
    "not-applicable",
]


@dataclass
class Area:
    area: str
    paths: list[str]
    q2: str
    formats: str
    status: str
    reason: str
    asset: str | None = None
    asset_ref: str | None = None
    id: str = ""
    notes: str | None = None
    last_reviewed: str | None = None

    def __post_init__(self) -> None:
        if not self.id:
            self.id = self.area

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> Area:
        return cls(
            area=data["area"],
            paths=list(data["paths"]),
            q2=data["q2"],
            formats=data["formats"],
            status=data["status"],
            reason=data["reason"],
            asset=data.get("asset"),
            asset_ref=data.get("asset_ref"),
            id=data.get("id", data["area"]),
            notes=data.get("notes"),
            last_reviewed=data.get("last_reviewed"),
        )


@dataclass
class TestFailure:
    format: str
    kind: str
    stage: str
    message: str

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> TestFailure:
        return cls(
            format=data["format"],
            kind=data["kind"],
            stage=data["stage"],
            message=data["message"],
        )


@dataclass
class DocResult:
    file: str
    status: str
    failures: list[TestFailure]
    formats: dict[str, str] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> DocResult:
        status = data.get("status")
        if "formats" not in data:
            if status is None:
                status = "legacy-passed" if data["passed"] else "legacy-failed"
            elif status in {
                "passed",
                "failed",
                "skipped",
                "passed-or-skipped",
                "unreported",
            }:
                status = f"legacy-{status}"
        return cls(
            file=data["file"],
            status=status,
            failures=[TestFailure.from_dict(item) for item in data["failures"]],
            formats=dict(data.get("formats", {})),
        )


@dataclass
class Row:
    number: int
    title: str
    state: str
    merged_at: str | None
    merged_by: str | None
    merge_commit: str
    head_sha: str
    head_repo: str | None
    labels: list[str]
    files: list[str]
    file_status: dict[str, str]
    linked_issues: list[int]
    ci_green: bool
    areas: list[Area] = field(default_factory=list)
    smoke_docs: list[str] = field(default_factory=list)
    tests: list[DocResult] = field(default_factory=list)
    tested: bool = False
    verdict: str | None = None
    reasons: list[str] = field(default_factory=list)
    evidence: list[str] = field(default_factory=list)
    test_evidence: list[str] = field(default_factory=list)
    action: str | None = None
    existing: list[str] = field(default_factory=list)
    q2_issue: str | None = None
    q2_issue_kind: str | None = None
    plan_digest: str | None = None
    prerequisite: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> Row:
        return cls(
            number=data["number"],
            title=data["title"],
            state=data["state"],
            merged_at=data["merged_at"],
            merged_by=data["merged_by"],
            merge_commit=data["merge_commit"],
            head_sha=data["head_sha"],
            head_repo=data["head_repo"],
            labels=list(data["labels"]),
            files=list(data["files"]),
            file_status=dict(data["file_status"]),
            linked_issues=list(data["linked_issues"]),
            ci_green=data["ci_green"],
            areas=[Area.from_dict(item) for item in data.get("areas", [])],
            smoke_docs=list(data.get("smoke_docs", [])),
            tests=[DocResult.from_dict(item) for item in data.get("tests", [])],
            tested=data.get("tested", False),
            verdict=data.get("verdict"),
            reasons=list(data.get("reasons", [])),
            evidence=list(data.get("evidence", [])),
            test_evidence=list(data.get("test_evidence", [])),
            action=data.get("action"),
            existing=list(data.get("existing", [])),
            q2_issue=data.get("q2_issue"),
            q2_issue_kind=data.get("q2_issue_kind"),
            plan_digest=data.get("plan_digest"),
            prerequisite=data.get("prerequisite"),
        )


@dataclass
class Report:
    version: int
    created: str
    q2_version: str
    q2_ref: str
    q2_bin: str | None
    strand_source: str | None
    rows: dict[str, Row]

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> Report:
        return cls(
            version=data["version"],
            created=data["created"],
            q2_version=data["q2_version"],
            q2_ref=data["q2_ref"],
            q2_bin=data["q2_bin"],
            strand_source=data["strand_source"],
            rows={
                str(number): Row.from_dict(row)
                for number, row in data["rows"].items()
            },
        )


def read_report(path: str) -> Report:
    with Path(path).open(encoding="utf-8") as stream:
        return Report.from_dict(json.load(stream))


def write_report(path: str, report: Report) -> None:
    destination = Path(path)
    destination.parent.mkdir(parents=True, exist_ok=True)
    with destination.open("w", encoding="utf-8", newline="\n") as stream:
        json.dump(report.to_dict(), stream, indent=2, ensure_ascii=False)
        stream.write("\n")
