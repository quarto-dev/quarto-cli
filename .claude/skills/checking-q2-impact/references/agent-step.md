# Agent step

Resolve only the areas the scripts could not decide. The default budget is **5 PRs per run**; the user may set a different budget. Count PRs, not areas or repros. Leave every PR beyond the budget unresolved so `record` combines it as `unclear`. The budget limits investigations; it never discards test evidence.

When several PRs are queued, use one focused subagent per investigated PR; the controller checks its evidence and writes the verdict through `set-verdict`. For a single PR, the controller may investigate directly: follow the brief below as its own instructions, keep the repro and both outputs in a fresh scratch directory, and record what it ran and read as the brief asks.

## Choose the work

Read the report after `test` and follow its printed `Agent queue:` order. The queue puts rows with a positive assertion failure first, then rows with an unknown-polarity failure, then the rest, with the oldest merge first within each group. Investigate as many queued rows as the budget allows, selecting only rows with `needs-check` areas or inconclusive test reasons. Typical cases are:

- no changed smoke-all document covers a user-facing change;
- a changed smoke-all `.md` or `.ipynb` document needs an agent check because `test` runs only `.qmd` documents;
- a document passed but per-assertion output is unavailable;
- an assertion is negative-only, unrecognized, or in a modified document;
- rendering or setup failed, or the format is unsupported;
- native and vendored areas need different reachability checks.

Keep the q2 binary path printed by `test`. Read [q2-map.md](q2-map.md) to identify the q2 area and relevant formats before writing the brief.

For the Quarto 1 side of the comparison, use a build that contains the PR's merge commit: a development build of `main` at or after that commit, or a release whose tag contains it. An older stable release shows pre-fix behavior and is not a valid baseline. Keep the exact build version and commit in the investigation notes. In `set-verdict` evidence, cite only the public reference described under "Write resolved areas", with the merge-commit containment result.

## Subagent brief

Fill every bracketed field. The brief must be self-contained; do not rely on the controller's conversation or on the subagent discovering the source PR.

```text
Investigate q2 impact for merged quarto-cli PR #[number]: [title].

Diff summary: [concise summary of the behavior changed and the files involved]
Linked issue: [issue number, URL, and relevant reported behavior, or "none"]
Report areas and reasons: [each needs-check area, formats, paths, and reason]
q2 area to inspect: [vendored asset/path or Rust crate/symbols from q2-map]
Relevant output formats: [formats to compare]
Quarto 1 command or binary: [command]
Quarto 1 version and build commit: [version and commit]
PR merge commit contained in that Quarto 1 build: [merge commit and check]
Cached q2 nightly binary: [path printed by the test step]
Fresh scratch directory: [new empty directory for this investigation]

Build a minimal repro.qmd from the PR diff and linked issue. Write the repro
yourself; isolate the changed behavior rather than copying an entire smoke-all
fixture. Verify that the Quarto 1 build contains the PR merge commit, then
render with that build and with the cached q2 nightly from the fresh scratch
directory. Run each relevant format and preserve the emitted document
or intermediate needed for comparison (for example, Typst source when that is
the behavior under test).

Compare the relevant output, not just exit codes. Use source reading to explain
reachability or locate a counterpart, not as a substitute for the behavioral
comparison. Inspect the vendored pin when the area is vendored.

For each difference, check whether Quarto 1 already behaved that way before
the PR, at the PR's base: the merge commit's first parent for a merge or squash
merge. A rebase merge puts each PR commit on `main`, so the merge commit's first
parent may already hold part of the PR. List `git log --first-parent --oneline`
from the merge commit down, match it in order against the PR's commits, and use
the parent of the oldest matched commit; when titles do not line up, compare the
patches or record the baseline as unresolved. Read the changed source at that base, or render with a build of it. An
older build is a valid baseline only after checking that no commit between it
and the base changes the behavior. A difference that predates the PR is a side
finding or a missing prerequisite, not evidence for this PR's gap.

Return separately:
1. RAN: every command, working directory, exit status, and observed output,
   including the Quarto 1 version, build commit, and merge-commit containment.
2. READ: every cited q2 file:line and what it establishes.
3. COMPARISON: the smallest output difference or equivalence that settles the
   relevant behavior for each format.
4. PROPOSED AREA STATUS: gap, handled, or unclear for each assigned area, with
   concise evidence suitable for set-verdict.
5. SIDE FINDINGS: any q2-only problem that is independent of the source PR.

Make no GitHub writes. If the repro is inconclusive, report unclear and name the
missing evidence.
```

The agent's repro is newly written investigation code. Keep it in the fresh scratch directory along with both tools' outputs so the controller can rerun it.

## Spot-check before recording

Do not relay a subagent's conclusion on its summary alone. Spot-check each central claim:

- for a behavioral claim, rerun the decisive repro with both Quarto 1 and q2 and inspect the cited output difference or equivalence;
- for a reachability or routing claim, open at least one cited `file:line` and verify that it says what the subagent reported;
- for a vendored claim, verify the asset and ref in `resources/vendored.toml` at the report's q2 ref.

If a central claim fails the spot-check, return it for more evidence or leave the area `unclear`.

## Write resolved areas

Use `set-verdict` only after the spot-check. Repeat `--area` for every area the evidence resolves and repeat `--evidence` for each evidence line:

```bash
python3 .claude/skills/checking-q2-impact/scripts/main.py set-verdict \
  --report <report.json> --pr N --status <gap|handled|unclear> \
  --area <area-id> --evidence "<concise finding>" \
  --evidence "<command and output or q2 file:line>"
```

Evidence for a `gap` or a prerequisite goes into a public q2 issue: write paths relative to the repo or the repro folder. Identify the Quarto 1 build by a public reference: the release version, or the upstream `main` commit it was built from. A local development build reports `99.9.9` and may sit on an unpushed commit; cite the upstream commit it is based on instead, after checking that the local commits do not change the rendered source. `record` replaces any remaining home or temp folder with `[home]` or `[tmp]`, but it cannot recognize other machine-specific details. The first evidence line becomes the area's `agent:` reason.

Pass the report's area id to `--area`. A bare area name works only when it matches one `needs-check` area; an ambiguous name is rejected before any area changes, and the error lists the matching ids and paths. `--area` may be omitted only when exactly one area is `needs-check`; naming ids explicitly is safer. A repro for one change must not settle a different untested area. `set-verdict` changes only unresolved areas, so a `handled` native result cannot conceal a `pending-revendor` hybrid result. `record` still applies severity across the whole row.

When missing q2 behavior prevents the PR's change from being tested, record the blockage and name the prerequisite:

```bash
python3 .claude/skills/checking-q2-impact/scripts/main.py set-verdict \
  --report <report.json> --pr N --status unclear \
  --area <area-id> --evidence "<what blocks the comparison>" \
  --prerequisite "<missing behavior>"
```

`--prerequisite` is valid only with `--status unclear`. It sets the reason `blocked by missing q2 prerequisite: <missing behavior>`; `record` plans the prerequisite issue described in [verdicts.md](verdicts.md).

For PRs outside the budget, or investigations without decisive evidence and no named prerequisite, leave the area unresolved rather than inventing a result. Test failures remain evidence for the agent; they never replace the behavioral comparison and spot-check.

## Side findings

A q2-only bug found during investigation is separate from the source PR's gap verdict. Draft a separate q2 issue with its own minimal repro and evidence, show that draft to the user, and file it only after explicit approval. Do not attach it automatically to the source PR's planned issue or label write.

`record` neither dedupes nor files side findings, so the agent does both by hand:

- Write each draft to `drafts/side-<pr>-<slug>.md` beside the report, where `<pr>` is the PR whose investigation found it and `<slug>` names the problem in a few words. One draft per problem: when another PR shows the same problem, mention it in the existing draft. Cite public references only, as for `set-verdict` evidence.
- Before showing the draft, search open and closed `quarto-dev/q2` issues and the q2 strands (`braid search` in a q2 checkout, or `.braid/snapshot.jsonl` at the report's q2 ref) for the problem's terms.
- End the draft with a `## Dedupe notes (for the reviewer, remove before filing)` section listing the searches, any candidate matches, and the PRs that revealed the problem.
- `--file-anyway` applies only to issues `record` plans, not to these drafts. When the user confirms a candidate, reuse it and file nothing new; otherwise file the draft only after the user dismisses every candidate and approves the draft text.
