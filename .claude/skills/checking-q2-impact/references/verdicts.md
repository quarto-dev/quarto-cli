# Verdicts and evidence rules

Use these rules to interpret the report and review a dry run. The scripts combine area results conservatively; an agent must supply evidence for behavior the scripts cannot establish.

## Verdicts

A PR receives the most severe applicable verdict:

`gap` > `unclear` > `pending-revendor` > `handled` > `not-applicable`

| Verdict | Meaning | q2 action |
|---|---|---|
| `gap` | q2 demonstrably lacks behavior introduced or fixed by the PR. This remains the verdict when q2 already tracks the gap. | Draft a q2 issue after dedupe, or link the existing q2 item. |
| `unclear` | Scripts and the budgeted agent step could not resolve at least one relevant area. | Keep the PR in the recheck queue; inspect the recorded reasons. |
| `pending-revendor` | The unresolved change is confined to vendored Quarto 1 content whose q2 asset pin predates the merge, with no more severe native or Rust finding. | Wait for q2's vendored update process; do not file a gap issue for this alone. |
| `handled` | The agent confirmed equivalent behavior for the unresolved area. Passing text-only test output is not sufficient in the current fallback. | No q2 issue. |
| `not-applicable` | The change has no user-facing q2 impact or affects only an area with no q2 counterpart, such as PDF/LaTeX/beamer-only code. | No q2 issue. |

`needs-check` is an internal area state, not a PR label. If it remains after testing and the agent step, the combined PR verdict is `unclear`. Resolving one area does not hide a more severe area elsewhere in the row.

## Prevent false gaps and false passes

### Establish the Quarto 1 baseline

For a PR's own smoke-all test, its green Quarto 1 CI is the baseline. `ci_green` requires a non-empty successful rollup, including the smoke checks. If CI is not green, the row cannot become `gap`; it becomes `unclear` with `Quarto 1 CI not green`.

The agent step is different: it renders its own minimal repro with both Quarto 1 and q2 and reports both commands and outputs.

### Count only relevant formats

- `native` covers `html`, `revealjs`, and `dashboard`.
- `hybrid` covers every other format.
- `all` covers every format.

Only failures in formats covered by a `needs-check` area count as new evidence. A failure in a hybrid format covered by a `pending-revendor` area is expected until re-vendor and is recorded as such, even when a broader `needs-check` area also covers that format. Native formats never fall under this rule: q2 renders them itself. A q2 failure in an unrelated area is not evidence that the source PR caused a gap.

### Distinguish render failures from assertions

A render failure, setup failure, or `Unknown format` gives no behavioral evidence for that format. Record the render or unsupported-format reason and leave the area for comparison; never turn it directly into `gap` or `handled`.

For assertion failures, inspect the detail lines:

| Polarity | Observed markers | Consequence |
|---|---|---|
| Positive | `Required pattern not found:`, `Expected selector to match:`, `Position assertion failed` | May establish a gap only under the conditions below. |
| Negative | `Illegal pattern found:`, `Expected selector NOT to match:`, `Negative assertion failed` | Never establishes a gap or handled result by itself. |
| Unknown | No recognized polarity marker | Requires agent comparison. |

A positive assertion failure establishes `gap` only when all of these hold:

1. The render succeeded in a relevant format.
2. The failing document was **added** by the PR, not merely modified.
3. Quarto 1 CI is green.

For a modified document, the failing assertion may predate the PR; leave the area for agent comparison. Negative-only and unrecognized assertions also remain unresolved because a trivial pass or failure can be unrelated to the behavior being checked.

### Treat passing output cautiously

Until `q2 call test --json` provides per-assertion results, a passing document becomes `unclear` with `passed; per-assertion output unavailable`, never `handled`. Text output cannot show whether a positive assertion actually exercised the PR's behavior.

If no counted evidence resolves an area, it remains `needs-check` for the agent queue. An agent may set `handled` only after comparing a relevant minimal repro and confirming equivalent behavior.

## Scope and GitHub records

- Check only PRs closed by merging. Open and closed-unmerged PRs are refused. Backlog selection targets merged PRs on `main`.
- The only quarto-cli write is one `q2-impact:<verdict>` label per PR. Never add a PR comment in any mode. The existing `q2` label has a different meaning and is not reused.
- Evidence lives in the local JSON report and, for gaps, the q2 issue. Later CI may also expose it through its summary and artifact.
- `q2-impact:unclear` is eligible for later selection; other verdict labels count as done unless `--recheck` is requested.
- A gap issue is titled `Port from Quarto 1: <PR title>`, cites the source PR, evidence, and routing, and ends with `<!-- quarto-cli-pr: N -->`.
- The final verdict label is applied after every other planned write. If issue creation succeeds and a later write fails, the report retains the issue identity for an idempotent rerun.

## Dedupe and snapshot limits

For `gap` rows, dedupe searches q2 issues, including closed issues, for the exact marker, source PR references, and linked issue numbers. It also searches q2 strands. Any candidate makes the default action `link-existing`; the verdict remains `gap`.

A candidate is not proof that it covers the same behavior. Show its title and state to the user. Use `--file-anyway N` only after the user rejects every candidate for that PR, then obtain approval for the new dry run. An exact marker match is this skill's own issue and is always reused, even with `--file-anyway`.

Without a q2 checkout, strand search reads q2's committed `.braid/snapshot.jsonl` at the report's nightly build ref. That snapshot can be weeks stale, so absence of a hit is weaker evidence than absence from a fresh search. Check `strand_source` in the report and disclose snapshot use when presenting a new issue draft. A supplied q2 checkout enables the fresh search path instead.
