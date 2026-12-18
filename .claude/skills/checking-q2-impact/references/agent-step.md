# Agent step

Resolve only the areas the scripts could not decide. The default budget is **5 PRs per run**; the user may set a different budget. Count PRs, not areas or repros. Leave every PR beyond the budget unresolved so `record` combines it as `unclear`. The budget limits investigations; it never discards test evidence.

When several PRs are queued, use one focused subagent per investigated PR; the controller checks its evidence and writes the verdict through `set-verdict`. For a single PR, the controller may investigate directly: follow the brief below as its own instructions, keep the repro and both outputs in a fresh scratch directory, and record what it ran and read as the brief asks.

## Choose the work

Read the report after `test` and follow its printed `Agent queue:` order. A PR takes the earliest group among its documents' classes, counting only the formats its open `needs-check` areas cover: `native` covers HTML, Revealjs and Dashboard, `hybrid` every other format, and `all` every format. A document from a text-era report counts with its summary class. The queue has six groups, in order:

0. `positive-fail`, and legacy failures with a positive marker;
1. `unknown-fail`, `render-failed`, `q2-failed`, `q2-expected-failure`, and legacy failures with unknown polarity;
2. `negative-fail` and other legacy failures;
3. `unsupported`, `error`, `skipped`, `unavailable`, legacy non-failure results, and rows without documents or without a covered format;
4. documents that passed with positive assertions (`positive-pass`) or without positive behavioral evidence (`negative-only`);
5. project-only Q-5-53 warnings (`project-warning`).

The oldest merge comes first within each group. Investigate as many queued rows as the budget allows, selecting only rows with `needs-check` areas or inconclusive test reasons. Typical cases are:

- no changed smoke-all document covers a user-facing change;
- a changed smoke-all `.md` or `.ipynb` document needs an agent check because `test` runs only `.qmd` documents;
- a document passed with positive assertions (`positive-pass`), which the queue places after failures and missing evidence;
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
Comparison: [output formats or command/project operations to compare]
Quarto 1 command or binary: [command]
Quarto 1 version and build commit: [version and commit]
PR merge commit contained in that Quarto 1 build: [merge commit and check]
Cached q2 nightly binary: [path printed by the test step]
Fresh scratch directory: [new empty directory for this investigation]

Build the smallest repro that exercises the behavior changed by the PR. Use
its diff and linked issue to identify what to compare. Verify that the Quarto 1
build contains the merge commit. Run both that build and the pinned q2 build
in the scratch directory, starting each from the same inputs. Preserve both
sets of outputs separately.

- For rendering changes, write a minimal repro.qmd rather than copying a whole
  smoke-all fixture. Render each relevant format and keep the document or
  intermediate that shows the behavior, such as the generated Typst source.
- For other changes, run the equivalent command or project operation. Compare
  the relevant messages, files and changes to project state.

Compare behavior, not just exit codes. Read source to explain reachability or
locate a counterpart, not as a substitute for the comparison. Check the asset
pin for vendored areas.

For each difference, establish how Quarto 1 behaved just before the PR:

- Merge commit or squash merge: use the merge commit's first parent.
- Rebase merge: start git log --first-parent --oneline at the recorded merge
  SHA, including that commit. Match the PR commits from newest to oldest.
  Use the parent of the oldest matched commit. Compare patches if titles differ.
- If you cannot verify the base, report the baseline as unresolved.

Read the changed source at that base or run the repro with a build of it. Use
an older build only after checking that no intervening commit changed the
behavior. A difference that predates the PR is a side finding or a missing
prerequisite, not evidence for this PR's gap.

Return separately:
1. RAN: every command, working directory, exit status, and observed output,
   including the Quarto 1 version, build commit, and merge-commit containment.
2. READ: every cited q2 file:line and what it establishes.
3. COMPARISON: the smallest difference or equivalence that settles the
   relevant behavior for each format or operation. When q2 reads Quarto 1
   input differently, say whether q2 marks the difference as intended: a
   "Differences from Quarto 1" docs section, a Q-x-y diagnostic, a
   qmd-syntax-helper conversion rule, or a q2 issue or strand that decides
   it. Cite the one that applies.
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

Use `set-verdict` only after the spot-check and the review under "Choose models" in [SKILL.md](../SKILL.md). Repeat `--area` for every area the evidence resolves and repeat `--evidence` for each evidence line:

```bash
python3 .claude/skills/checking-q2-impact/scripts/main.py set-verdict \
  --report <report.json> --pr N --status <gap|handled|unclear> \
  --area <area-id> --evidence "<concise finding>" \
  --evidence "<command and output or q2 file:line>"
```

`record` does not copy the `--evidence` lines into the q2 issue: summarize the relevant findings in the body described under "Write the q2 issue body". Still write paths relative to the repo or the repro folder, and identify the Quarto 1 build by a public reference: the release version, or the upstream `main` commit it was built from. A local development build reports `99.9.9` and may sit on an unpushed commit; cite the upstream commit it is based on instead, after checking that the local commits do not affect the behavior under test. The first evidence line becomes the area's `agent:` reason.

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

## Write the q2 issue body

For every PR left `gap`, or `unclear` with a prerequisite, write the q2 issue body as Markdown to `issue-body/<pr>.md` beside the report, following this layout. `record` checks only that the opening paragraph cites the PR, the four headings are present, the report's q2 ref appears somewhere in the body, the body cites the PR's merge commit as `quarto-dev/quarto-cli@<sha>`, and no `quarto-cli#N` short reference is used; it refuses to plan the issue until those pass, then hides home and temp folders as `[home]` and `[tmp]` and appends the `<!-- quarto-cli-pr: N -->` marker. Write for a q2 developer who has not read the quarto-cli PR, possibly q2's autofix agent, so keep one request per issue.

1. Opening paragraph, before any heading: cite the PR as `quarto-dev/quarto-cli#N` with its title in parentheses, then say what q2 does differently (port), or which missing q2 feature keeps the change from being ported (prerequisite). For a gap with a blocked area on the same PR, name that area here.
2. `## Expected behavior`: the q2 behavior that would close the issue, stated so a test can check it.
3. `## Reproduce`: each repro input file, named in a code span and followed by a fenced block with its content; then one bullet for Quarto 1, cited as `Quarto 1 (a build that includes quarto-dev/quarto-cli@<merge-sha>, the PR's merge commit)`, never by the build's own tip commit, which links to an unrelated commit, and one for q2, cited by the report's `q2_version` (the nightly) or, when that is empty for a local build, by `quarto-dev/q2@<q2_ref>`, each with the observed output. If q2 cannot run the repro, say what blocked it.
4. `## Where in q2`: q2 `file:line` pointers in code spans, at the report's q2 ref (include the ref here), with what each line does, plus any q2 strand or issue that already tracks the work.
5. `## Test in Quarto 1` (or `## Tests in Quarto 1`): the quarto-cli test files that cover the behavior, the natural model for a q2 test. Pick them from the PR's diff; leave out fixtures such as `.gitignore`. If no test in the diff covers the behavior, say so; the heading is still required.

Throughout, put code, attributes, selectors, class names, options, warnings and paths in code spans, and write cross-repo references in full (`quarto-dev/quarto-cli#N`, `quarto-dev/quarto-cli@<sha>`): inside q2, `#N` and a bare SHA link to q2's own issues and commits. Quarto 1 issue numbers count too, so cite the PR's linked issue the same way.

### Migration differences

A migration difference is Quarto 1 authoring input (syntax, attributes, cell forms) that q2 rejects, ignores, or reads differently, where q2 marks the difference as intended: a "Differences from Quarto 1" section in q2's `docs/`, a diagnostic page under `docs/errors/`, a `qmd-syntax-helper` conversion rule for a sibling construct, or a q2 issue or strand deciding it. q2 may be stricter than Quarto 1, but a Quarto 1 document must never render silently into something else. q2 can match Quarto 1, give a diagnostic that names the construct, or convert it with a `qmd-syntax-helper` rule (a rule run on request meets the floor below only when q2 also detects the construct while rendering and points to the rule); several q2 diagnostic pages already point to `qmd-syntax-helper check|convert -r <rule>`. Choosing among these is a q2 maintainer decision, so the issue frames the finding as a noticed difference, lists the three options, and recommends one only when q2 has already decided a sibling case. Its `## Expected behavior` states the floor every option meets: a Quarto 1 document using the construct either renders as in Quarto 1 or gets a message naming the change and how to update. Add who is affected: the quarto.org page documenting the Quarto 1 syntax, when there is one. If q2 already gives such a message for a side finding, nothing needs filing; report it to the user. For a PR's own gap, cite the message in the evidence and continue with the issue body and dedupe as usual.

This framing changes the issue text only. The verdict rules in [verdicts.md](verdicts.md) are unchanged, and without a sign of intent the finding stays an ordinary port or bug issue. That includes missing or wrong output for valid input, such as a dropped HTML attribute.

## Side findings

A q2-only bug found during investigation is separate from the source PR's gap verdict. Draft a separate q2 issue with its own minimal repro and evidence, show that draft to the user, and file it only after explicit approval. Do not attach it automatically to the source PR's planned issue or label write.

`record` neither dedupes nor files side findings, so the agent does both by hand:

- Write each draft to `drafts/side-<pr>-<slug>.md` beside the report, where `<pr>` is the PR whose investigation found it and `<slug>` names the problem in a few words. One draft per problem: when another PR shows the same problem, mention it in the existing draft. Cite public references only and follow the Markdown conventions of "Write the q2 issue body".
- Before showing the draft, search open and closed `quarto-dev/q2` issues and the q2 strands (`braid search` in a q2 checkout, or `.braid/snapshot.jsonl` at the report's q2 ref) for the problem's terms. For a migration difference, also search q2's `docs/errors/` pages, its "Differences from Quarto 1" sections, and its `error-messages` issues for the construct.
- Frame a migration difference as described under "Migration differences", with a title that names the difference rather than asking for a port.
- End the draft with a `## Dedupe notes (for the reviewer, remove before filing)` section listing the searches, any candidate matches, and the PRs that revealed the problem.
- `--file-anyway` applies only to issues `record` plans, not to these drafts. When the user confirms a candidate, reuse it and file nothing new; otherwise file the draft only after the user dismisses every candidate and approves the draft text.
