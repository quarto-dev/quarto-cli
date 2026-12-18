---
name: checking-q2-impact
description: Use when checking q2 impact for a quarto-cli PR or branch, reviewing a backlog of merged PRs, or answering "does q2 have this" for a quarto-cli change.
---

# Check q2 impact

Check whether a merged quarto-cli PR requires work in q2. The scripts collect evidence against a pinned q2 build and save it in a JSON report. The agent investigates unresolved behavior. Smoke-test results alone never establish a gap or confirm parity.

For a branch, first identify its merged PR. Open and unmerged PRs are out of scope. GitHub writes require an approved dry run.

## Run the scripts

Run from the quarto-cli repository root with Python 3.11.4 or later and an authenticated `gh`. Python 3.11.4 added the tarfile extraction filter used by the scripts. Use `python3` below, `python` on Windows, or replace `python3` with `uv run --no-project`. The agent step also needs a Quarto 1 build that contains the PR's merge commit: a development build of `main` at or after it, or a release whose tag contains it.

Choose one report path in a scratch directory and use it for every step. The examples write it as `<report.json>`. Selection records the q2 nightly version and build ref; `test` downloads and caches that nightly, then prints the cached binary path needed for agent repros. To pin a local q2 build instead, pass both `--q2 <bin>` and `--q2-ref <sha>` to `select`.

## Choose models

This skill sets no model, so choose the session model when the session starts: a mid-tier or high-tier model, at medium reasoning effort or higher, never a low-tier model or low effort. Mechanical work suits a mid-tier model: running the scripts, the investigation subagents' repros, spot-check reruns, and writing issue bodies and drafts. Judgement gets a high-tier review before it reaches the report or the user, at two points:

- Before `set-verdict`: each proposed area status (`gap`, `handled` or `unclear`) and each claim that a difference is a deliberate q2 choice. `set-verdict` resolves only `needs-check` areas, so a recorded status cannot be revised.
- After the `record` dry run, before showing it to the user: whether each dedupe candidate is a duplicate, related, or points the opposite way, and whether each claim in the issue bodies and side-finding drafts is verified, absence claims such as "no warning" above all.

In a mid-tier session, take the review from a high-tier subagent once the work under review is finished, never alongside it, or from an advisor tool that already sees the session. Give the first review the report path, the proposed statuses with their evidence and the repro scratch directories. Give the second the dry-run output, the dedupe candidates, the `issue-body/` and `drafts/` files and the repro scratch directories. Ask each to falsify every claim and return objections only. In a high-tier session the controller does this review itself. Check each objection against the evidence before acting on it. Correct planned issue text in `issue-body/<pr>.md`, not in the generated `drafts/q2-issue-<pr>.md`, which `record` rewrites on every run; then rerun `record` with the same options and show the regenerated plan and draft for approval. The review never runs `set-verdict` or `record --apply`, and the approval gates below still apply.

## Check one merged PR

To check several named PRs, give each its own report path: `select` takes one PR and overwrites the report, and the agent budget applies per report.

1. Select the PR, classify every changed path against the routing table and q2's vendored pins, then run the PR's changed smoke-all `.qmd` documents with q2:

   ```bash
   python3 .claude/skills/checking-q2-impact/scripts/main.py select N --report <report.json> &&
     python3 .claude/skills/checking-q2-impact/scripts/main.py classify --report <report.json> &&
     python3 .claude/skills/checking-q2-impact/scripts/main.py test --report <report.json>
   ```

   For PRs with unresolved areas, `test` gets the changed smoke-all `.qmd` documents and their fixtures from the merge commit. It uses local Git objects when available and falls back to GitHub. List any changed smoke-all `.md` or `.ipynb` documents for the agent instead.

   Keep the printed q2 binary path and follow the printed agent queue. Read the report's areas, reasons, and test results. For unresolved areas, follow [references/agent-step.md](references/agent-step.md); use [references/q2-map.md](references/q2-map.md) to locate the counterpart.

2. Build the dry run:

   ```bash
   python3 .claude/skills/checking-q2-impact/scripts/main.py record --report <report.json>
   ```

   This combines the verdict, searches for existing q2 work, prints every planned write, and writes any q2 issue draft under `drafts/` beside the report. It builds each new draft from the `issue-body/<pr>.md` the agent step wrote; a PR whose existing q2 issue is reused needs no body. If `record` reports a missing body or a validation error, fix `issue-body/<pr>.md` and rerun the dry run. Read [references/verdicts.md](references/verdicts.md) before interpreting the result.

3. Show the user each verdict, its reasons and evidence, every dedupe candidate, and every issue draft. A candidate is a possible match, not proof of coverage. If the user rejects every candidate for PR N, repeat the dry run with `--file-anyway N`. The skill always reuses its own issue for the same PR and issue kind (port or prerequisite).

4. Only after the user approves that dry run, apply it:

   ```bash
   python3 .claude/skills/checking-q2-impact/scripts/main.py record --report <report.json> --apply
   ```

   Repeat every `--file-anyway N` option from the approved dry run on this apply command. The dry run saves each row's plan in the report; `--apply` stops before any write when a row's writes, issue text, or dedupe candidates differ from that last dry run, including after a partial apply. Then rerun the dry run and get approval again.

## Check the merged backlog

Start with the backlog selector, then run the same `classify` → `test` → agent step → dry-run `record` sequence for the whole report:

```bash
python3 .claude/skills/checking-q2-impact/scripts/main.py select --backlog --report <report.json>
```

The default window starts at `v1.11.6` and selects 20 eligible PRs. Use `--since <tag|YYYY-MM-DD>`, `--limit N`, or `--recheck` when requested. Selection order is: `gap` PRs whose q2 issue is closed with the fix in the pinned nightly, unchecked PRs, then recurring `unclear` rows. It prints each PR it reselects or skips; see "Recheck after q2 closes an issue" in [references/verdicts.md](references/verdicts.md). Apply writes only after the user approves every row in the dry run.

For fresher strand dedupe when a q2 checkout is available, pass `--q2-checkout <dir>` to `record` or set `Q2_CHECKOUT`. Otherwise `record` uses the snapshot at the report's q2 ref and records that source.

## Summarize recorded verdicts

```bash
python3 .claude/skills/checking-q2-impact/scripts/main.py summary
python3 .claude/skills/checking-q2-impact/scripts/main.py summary --since YYYY-MM-DD --json
```

`summary` is read-only. It groups PRs by their `q2-impact:*` label and lists each PR's own q2 issues with their state. A header such as `gap (3, 2 closed in q2)` counts PRs whose issue q2 has closed, and `--json` adds a `q2_issues` list to each row.

## Load references when needed

- [references/verdicts.md](references/verdicts.md): before deciding, explaining, or approving a verdict; when a test passes or fails unexpectedly; and before resolving dedupe candidates.
- [references/agent-step.md](references/agent-step.md): whenever areas remain `needs-check`, a row has no decisive smoke-test evidence, or an agent repro is needed.
- [references/q2-map.md](references/q2-map.md): when locating q2 code, distinguishing native from hybrid formats, checking vendored coverage, or assessing re-vendor reachability.

## Approval gates

- Run `record --apply` only after the user has approved the exact dry run, including its labels and issue drafts, and repeat every approved `--file-anyway N` option.
- File a q2 issue that `record` plans only when dedupe returned no candidates, or the user explicitly rejected every candidate and approved a new dry run using `--file-anyway`.
- File a side-finding draft only as described under "Side findings" in [references/agent-step.md](references/agent-step.md): reuse a confirmed candidate, otherwise file after the user dismisses every candidate and approves the draft.
