# Agent step

Resolve only the areas the scripts could not decide. The default budget is **5 PRs per run**; the user may set a different budget. Count PRs, not areas or repros. Leave every PR beyond the budget unresolved: `record` combines it as `unclear` unless the test step already established `gap`, which stands. The budget limits investigations; it never discards test evidence.

Use one focused subagent per investigated PR. The controller remains responsible for checking its evidence and writing the verdict through `set-verdict`.

## Choose the work

Read the report after `test` and select rows with `needs-check` areas or inconclusive test reasons. Typical cases are:

- no changed smoke-all document covers a user-facing change;
- a document passed but per-assertion output is unavailable;
- an assertion is negative-only, unrecognized, or in a modified document;
- rendering or setup failed, or the format is unsupported;
- native and vendored areas need different reachability checks.

Keep the q2 binary path printed by `test`. Read [q2-map.md](q2-map.md) to identify the q2 area and relevant formats before writing the brief.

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
Cached q2 nightly binary: [path printed by the test step]
Fresh scratch directory: [new empty directory for this investigation]

Build a minimal repro.qmd from the PR diff and linked issue. Write the repro
yourself; isolate the changed behavior rather than copying an entire smoke-all
fixture. Render it with Quarto 1 and with the cached q2 nightly from the fresh
scratch directory. Run each relevant format and preserve the emitted document
or intermediate needed for comparison (for example, Typst source when that is
the behavior under test).

Compare the relevant output, not just exit codes. Use source reading to explain
reachability or locate a counterpart, not as a substitute for the behavioral
comparison. Inspect the vendored pin when the area is vendored.

Return separately:
1. RAN: every command, working directory, exit status, and observed output.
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
  --area <area-name> --evidence "<concise finding>" \
  --evidence "<command and output or q2 file:line>"
```

Evidence for a `gap` goes into a public q2 issue: write paths relative to the repo or the repro folder. `record` replaces any remaining home or temp folder with `<home>` or `<tmp>`, but it cannot recognize other machine-specific details. The first evidence line becomes the area's `agent:` reason. `--area` may be omitted only when exactly one area is `needs-check`; naming areas explicitly is safer. A repro for one change must not settle a different untested area. `set-verdict` changes only unresolved areas, so a `handled` native result cannot conceal a `pending-revendor` hybrid result. `record` still applies severity across the whole row.

For PRs outside the budget, or investigations without decisive evidence, leave the area unresolved rather than inventing a result. Do not run `set-verdict` on such an area: a test failure counts as evidence only while its area is `needs-check`, so setting it to `unclear` discards an automatic `gap`.

## Side findings

A q2-only bug found during investigation is separate from the source PR's gap verdict. Draft a separate q2 issue with its own minimal repro and evidence, show that draft to the user, and file it only after explicit approval. Do not attach it automatically to the source PR's planned issue or label write.
