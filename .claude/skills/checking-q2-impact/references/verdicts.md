# Verdicts and evidence rules

Use these rules to interpret the report and review a dry run. Scripts decide only the factual verdicts `not-applicable` and `pending-revendor`; otherwise they leave areas `needs-check` and attach routing and test evidence. An agent decides behavioral `gap` and `handled` verdicts, subject to the contained-pin exception below.

## Verdicts

A PR receives the most severe applicable verdict:

`gap` > `unclear` > `pending-revendor` > `handled` > `not-applicable`

| Verdict | Meaning | q2 action |
|---|---|---|
| `gap` | q2 demonstrably lacks behavior introduced or fixed by the PR. This remains the verdict when q2 already tracks the gap. | Draft a q2 issue after dedupe, or link the existing q2 item. |
| `unclear` | Scripts and the budgeted agent step could not resolve at least one relevant area, including when a missing q2 prerequisite blocks the comparison. | Keep the PR in the recheck queue; inspect the recorded reasons. Draft and dedupe a prerequisite issue when one is named. |
| `pending-revendor` | The unresolved change is confined to vendored Quarto 1 content whose q2 asset pin predates the merge, with no more severe native or Rust finding. | Wait for q2's vendored update process; do not file a gap issue for this alone. |
| `handled` | The agent confirmed equivalent behavior for the unresolved area, or the controller settled a contained vendored pin under the registry-note rule below. Passing test results, including positive assertions, never establish it. | No q2 issue. |
| `not-applicable` | The change has no user-facing q2 impact or affects only an area with no q2 counterpart, such as quarto-cli's CI configuration. | No q2 issue. |

`needs-check` is an internal area state, not a PR label. If it remains after testing and the agent step, the combined PR verdict is `unclear`. Resolving one area does not hide a more severe area elsewhere in the row.

## Prevent false gaps and false passes

### Tie failures to the PR's changed behavior

Quarto 1 CI status is only a hint; it is not a behavioral baseline. Every q2 test failure remains attached to the row as evidence, including a hybrid-format failure under a `pending-revendor` area. No failure is discarded by format or area status, and no failure determines a verdict by itself.

The agent names the behavior introduced or fixed by the PR and shows how each failing assertion it relies on tests that behavior. If the assertion does not exercise the PR's change, the agent builds a minimal repro that does. A failure unrelated to that change is a side finding, not evidence for this PR's verdict.

Format routing still determines which counterpart to inspect:

- `native` covers `html`, `revealjs`, and `dashboard`.
- `hybrid` covers other supported render formats, including PDF, LaTeX and Beamer.
- `all` covers every format.

### Distinguish render failures from assertions

A render failure or setup failure does not settle behavior for that format. An `Unknown format:` render failure means q2 lacks the format (`unsupported`). Preserve the render or unsupported-format evidence and leave the area for comparison.

For assertion failures, inspect the detail lines:

| Polarity | Count rule and markers for mixed assertions | Consequence |
|---|---|---|
| Positive | `positive > 0` and `negative == 0`. For mixed assertions (`positive > 0` and `negative > 0`): `Required pattern not found:`, `Expected selector to match:`, `Position assertion failed` | Give the failure priority in the agent queue; tie it to the changed behavior before using it for a verdict. |
| Negative | `positive == 0` and `negative > 0`. For mixed assertions: `Illegal pattern found:`, `Expected selector NOT to match:`, `Negative assertion failed` | Preserve the failure for agent comparison; it establishes no verdict by itself. |
| Unknown | `positive == 0` and `negative == 0`, or a mixed assertion with no recognized polarity marker | Give the failure agent-queue priority after positive failures and compare the behavior directly. |

A mixed assertion whose detail lines carry both a positive and a negative marker counts as positive.

A failed `noErrorsOrWarnings` is unknown-polarity evidence whose warning codes the agent reads: q2 reports some of its own missing behavior there, for example Q-2-58 "Quarto 1 diagram cell is not run". The exception is `project-warning`, where every warning or error line names only Q-5-53 (`_quarto.yml` without `quarto-required`); this is project setup, not behavior, and is lowest in the agent queue.

The agent uses the PR diff and linked issue to distinguish the changed behavior from pre-existing or unrelated failures, regardless of whether the smoke document was added or modified.

### Treat passing output cautiously

q2's per-assertion results are evidence for the agent and queue order only; they never determine an area verdict. Read the per-format classes before the document summary: a document summarized as `unsupported` can still carry `positive-pass` for another format. `positive-pass` marks a format where at least one explicit positive assertion passed, which still needs the relevant minimal repro below. `negative-only`, `project-warning`, `skipped`, `unsupported`, `q2-*` and `legacy-*` supply no passing behavioral evidence. A passing `shouldError` assertion alone is not positive evidence.

If the evidence does not resolve an area, it remains `needs-check` for the agent queue. An agent may set `handled` only after comparing a relevant minimal repro and confirming equivalent behavior.

### Record a missing prerequisite

When q2 lacks behavior on which the PR's change builds, the missing prerequisite can prevent the PR's own change from being tested. Resolve the affected area as `unclear` with `--prerequisite "<missing behavior>"` and evidence explaining the blockage. `record` plans an issue titled `Prerequisite for Quarto 1 port: <missing behavior>`, with the body the agent writes (see "Write the q2 issue body" in [agent-step.md](agent-step.md)) and the `<!-- quarto-cli-pr: N -->` marker. It applies the same dry-run, dedupe, approval, and q2-label rules as a gap issue. The prerequisite issue is planned only while the row's verdict stays `unclear`: if another area of the same PR is a confirmed `gap`, `record` plans the gap issue instead, and its opening paragraph names the blocked area. Backlog selection skips the blocked PR while that prerequisite issue is open, and while it is closed as completed with the fix not yet in the pinned q2 build. It prints each PR it skips. Selecting the PR by number still proceeds, with a warning naming an open prerequisite.

### Resolve a contained vendored pin

A merge commit contained in an asset's ref establishes ancestry only, so the area stays `needs-check`. The controller may use `set-verdict` to record `handled` without a behavioral agent repro only when all of these hold:

1. The asset's registry note explicitly shows that the changed file is carried as an **unpatched copy**.
2. Only pandoc-hybrid formats are affected; native formats still require the Rust behavioral check.
3. The evidence includes the exact note line, `asset@ref`, and the note's `last_reviewed` date.

Notes apply per asset. A note that mixes copied and patched files does not qualify. Every other contained-pin case goes to the agent within the budget. A registry note never establishes `gap`.

## Scope and GitHub records

- Check only PRs closed by merging. Open and closed-unmerged PRs are refused. Backlog selection targets merged PRs on `main`.
- The only quarto-cli write is one `q2-impact:<verdict>` label per PR. Never add a PR comment in any mode. The existing `q2` label has a different meaning and is not reused.
- Evidence lives in the local JSON report. Later CI may also expose it through its summary and artifact. A q2 issue for a gap or prerequisite carries the agent-written body instead: repro, results and q2 pointers.
- `q2-impact:unclear` is eligible for later selection. Other verdict labels count as done unless `--recheck` is requested, or the PR is a `gap` whose own q2 issue was closed (see below).
- A gap issue is titled `Port from Quarto 1: <PR title>`, carries the agent-written body from `issue-body/<pr>.md`, and ends with `<!-- quarto-cli-pr: N -->`. Routing stays in the local report.
- Write order: any missing `q2-impact:*` label is created in quarto-cli first, then the q2 issue, then the new `q2-impact:<verdict>` label is added, then removal of old `q2-impact:*` labels. If issue creation succeeds and a later write fails, the report retains the issue identity for an idempotent rerun.

## Recheck after q2 closes an issue

A label is set at check time. When q2 closes the skill's issue, the quarto-cli label changes only after a recheck:

- `select --backlog` finds each PR's own q2 issues by title prefix and the `<!-- quarto-cli-pr: N -->` marker. A `gap` PR whose port issue is closed as completed is selected again, before unchecked PRs, once the pinned q2 build contains the fix. The fix is the commit or merged PR that closed the issue, and containment is checked with GitHub's compare API. An issue closed without a linked fix counts as contained once the nightly was published after the close. If the build does not contain the fix yet, selection prints `skipped PR N: ... fix is not in nightly <ref>`. `--recheck` selects the PR anyway.
- An issue closed as not planned is not reselected. `summary` shows it as `closed (not planned)` so the user can decide.
- The recheck runs the normal pipeline. The new verdict replaces the old label: `handled` when the agent confirms parity, or the next most severe verdict of the remaining areas, such as `pending-revendor`.
- If the verdict is still `gap`, or still `unclear` with the same prerequisite, `record` links the closed own issue and the dry run prints `warning: quarto-dev/q2#M is closed ... ask the user whether to reopen it`. Show the warning to the user. `--file-anyway` does not file a new issue in its place, because the skill always reuses its own issue.

## Dedupe and snapshot limits

For `gap` rows and prerequisite `unclear` rows, dedupe searches q2 issues, including closed issues, for the exact marker, source PR references, and linked issue numbers. It also searches q2 strands, and searches both for every q2 tracker id in the row's evidence: `bd-` followed by an optional slug and 8 characters, such as `bd-hj1ehfn8` or `bd-repo-actions-missing-99ezd2fe`. Older shorter ids (`bd-068k`) cannot be told from words, so search them by hand. Any candidate makes the default action `link-existing`; the verdict remains `gap` or `unclear`, respectively. A row planned `link-existing` that has no issue of its own still gets a draft when its `issue-body/<pr>.md` exists and passes the layout check (otherwise `record` warns: fix the body and rerun the dry run; an undecodable file still stops `record`, so write bodies as UTF-8), headed `Conditional draft: file only if you reject <candidates>`, so the user can read the issue text before rejecting the candidates. `--apply` never files it; `--file-anyway N` replaces it with the real draft.

A candidate is not proof that it covers the same behavior. Show its title and state to the user. Use `--file-anyway N` only after the user rejects every candidate for that PR, then obtain approval for the new dry run. The skill always reuses an issue with the exact PR marker and matching title prefix (port or prerequisite), even with `--file-anyway`.

The automated search can miss work that never mentions the source PR or linked issue numbers. Before proposing a new issue, search open and closed q2 issues and strands for the behavior or prerequisite itself. Write any tracker ID from q2 diagnostics into the evidence, where dedupe picks it up. Show additional matches to the user; if one covers the behavior, stop before applying a plan that would file a duplicate. To record it, add its reference (`quarto-dev/q2#N` or `strand:<id>`) to the PR row's `existing` list in the report, then rerun the dry run without `--file-anyway`: `record` keeps those references and plans `link-existing`.

Without a q2 checkout, strand search reads q2's committed `.braid/snapshot.jsonl` at the report's nightly build ref. That snapshot can be weeks stale, so absence of a hit is weaker evidence than absence from a fresh search. Check `strand_source` in the report and disclose snapshot use when presenting a new issue draft. A supplied q2 checkout enables the fresh search path instead.
