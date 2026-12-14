# Runtime migration: moving quarto-cli off Deno

This directory holds the decision record, the spike that validated it, the review that reshaped the plans, and one implementation plan per pull request, in the order the PRs should land.

**New to this work?** Read `HANDOFF.md` first; its "Start here" section gives the reading order.
This README is the execution index.

- `00-assessment.md`: the assessment and decision record (situation, options, impact, phased plan, spike results, module-by-module refactoring plan), with an errata section dated 2026-10-15.
  Read sections 10 and 11 before any plan.
- `REVIEW-2026-10-15.md`: the principal review of the first draft of the plans (structural findings S1–S13, per-plan defects, the landing strategy, the decisions taken in its section 6).
  The plans below are the reworked version.
- `REVIEW-2026-10-16.md`: the Codex review of the reworked plans (R01–R21 and eleven open decisions).
  `TRIAGE-2026-10-16.md` verifies each finding and splits the follow-up into decisions (A, taken), a reconciliation pass (B, landed on 2026-10-16; the commit per item is listed in the triage) and local plan corrections (C, applied 2026-10-16 and 2026-10-17, one commit per row listed in the triage; its step-4 re-read is complete).
  Its A9–A11 are still open; see "Decisions and conventions" below.
  The organisation review of 2026-10-17 (`/mnt/project-files/revue-organisation/`, report in French) added the "Roles", "Release calendar" and "Open decisions with an owner" subsections, ground rule 8 and step 0 of "How to execute a plan".
- `SPIKES.md`: the two time-boxed spikes that sit inside Phase 2 (Spike #2 on Deno's Node compatibility and the dual-runtime window; Spike V on the test runner).
  Their outcomes set constants in PRs 28, 29, 31, 33 and 37.
- `spike/`: the throwaway tooling that ran the unmodified CLI on Node 22.
  It is the reference for PR 26.
- `OPEN-DECISIONS.md`: open choices, settled decisions, and corrections to plans that have not run yet. Follow its reading order at step 0.
- `_TEMPLATE.md`: plan structure and the normative shared vocabulary for `src/deno_ral/`; every plan uses these names and signatures.
- `NN-*.md`: one plan per PR.
  Each is self-contained: spec, files, tasks with checkbox steps, verification commands, review checklist, risks, and a suggested executor (Opus or Sonnet; the "Difficulty" column of the sequence) with a size estimate.
- `HANDOFF.md`: start here; state of the work, the reading order and how the work is tracked.
  `HANDOFF-HISTORY.md` keeps the per-merge log and the planning-era notes moved out of it.

## Ground rules that every PR follows

1. Every PR lands on `main` one at a time and ships on Deno until PR 33.
   The full existing test suite is the gate; from PR 26 a real-Node job runs the layer's unit tests per PR with a known-failures list that may only shrink; PR 32 makes the bucketed Node matrix required.
2. Application code never calls `Deno.*` and never imports the standard library directly, except the runtime-neutral import-map seams the std boundary rule allow-lists (`async`, `crypto`, `datetime`, `streams`, `io/*`, `log` other than `log/file-handler`, `fmt/printf`, `dotenv/stringify`; the rule is in `02-runtime-boundary-check.md`, the module inventory behind it in `22-std-import-seams.md`); everything else imports `src/deno_ral/`.
   PR 02 adds a CI ratchet with five scopes (`src`, `src-js`, `resources`, `package/src`, `tests`) whose counts can only go down.
   PR runs count only the PR's own increase (PR 02c); main keeps the absolute baseline.
3. Runtime-shaped APIs (process, HTTP, TCP, watch, key-value, errors) get Quarto's own interface.
   Plain filesystem and environment calls keep Deno's names so the codemods are mechanical and reversible (`--reverse`).
4. No synchronous network calls in any interface.
5. Each `deno_ral` module ships with a contract test under `tests/unit/ral/`; those tests are the compatibility contract for the Node implementations and run on real Node from PR 26 on.
6. The flip (PR 33) switches the CLI to Node but keeps Deno downloaded as a tool for `quarto run` and `build-ts-extension` until PRs 35 and 36 move them; PR 37 stops downloading it.
   Every Phase 3 PR is green and revertible on its own.
   If Spike #2 passes, one prerelease cycle ships both runtimes behind `QUARTO_RUNTIME=node|deno`.
7. Plans are executed as [`AGENTS.md`](AGENTS.md) says: at most one plan task per agent session, in a worktree, one PR per branch, reviewed on their own.
   The tool that starts those sessions is the maintainer's choice (PRs 10–12 ran one sub-agent per task under a lead session); `AGENTS.md` makes the `superpowers` line of the plan headers optional.
   Codemod PRs are generated from fresh `main` and merged the same day; a conflict is resolved by resetting the file and re-running the codemod, never by hand.
   Branching model (decided 2026-10-21): no stacked PRs, no group merges.
   Parallel work runs as concurrent worktrees inside one dependency tier (03–06 after 00b; 10–13 after 09), never as a stack: every parent merge would restack the children and re-run the full CI matrix per layer, and each plan's step 0 re-checks its `path:line` citations against merged `main`, which a long-lived stack would rot.
   Group merges are out because each plan's acceptance criteria and baseline steps assume it lands individually.
   The Phase 0 critical path is 00a → 00b → 03–06 → 07b and never waits for a worktree slot; 07a can run after 00b. Other work can run alongside it once its prerequisites are met (see the sequence below).
8. Shared files are never merged by hand (organisation review of 2026-10-17, `/mnt/project-files/revue-organisation/`).
   After a rebase: `tools/runtime-boundary-baseline.json` is regenerated with `quarto run --dev tools/check-runtime-boundary.ts --update-baseline` (`--accept-increase` when the plan says so) and the plan's expected delta is re-read against the new `main`; `deno.lock` (committed since #15259) is regenerated after taking `main`'s copy using the merged update procedure (`QUARTO_UPDATE_DENO_LOCK=1`, see `dev-docs/add-typescript-dependency.md`); `tools/node-bundle/deno-shim.mjs` and `known-failures.json` are re-checked with `node tools/node-bundle/build.mjs --check-shim` and `run-unit-on-node.mjs`; a table row added to `.claude/rules/typescript/deno-ral.md` or a changelog line is re-applied on top of `main`'s version.
   Suggested merge order where the graph allows parallel work: 03 → 04 → 05 → 06 (simplest first); 20 before 23 and 24 (PR 20 edits `package/src` and `tests/` files those codemods rewrite; a codemod PR opened after 20 merged picks up its edits); 34 before 35 and 36 (34 creates `dev-docs/runtime-migration/docs-updates.md`; 35 and 36 create it if it is absent); 28, 29 and 30 may run in parallel and each re-runs the two shim checks after rebasing on the others.

## Decisions and conventions

Initial decisions: 2026-10-15 (`REVIEW-2026-10-15.md` section 6).
The corrections below supersede their release assumptions after the early 1.11 stable release.
Later executors apply the open-decisions rows at step 0; historical assessments and unexecuted plans retain their original text.

- Releases (corrected 2026-11-03): 1.11.9 shipped on Deno 2.9.8 without the Phase 1 codemods or the script notice.
  1.12 targets the boundary work on Deno and the `quarto run` deprecation notice (PR 00c); Phase 1 codemods land before the `v1.12` branch is cut.
  1.13 targets Node (PRs 33–36); PR 37 targets 1.14.
  Preserve one stable release of warning before changing script runtimes.
  Backports to `v1.11` and older use the codemod's `--reverse` mode where the target still calls `Deno.*` directly (step added to `dev-docs/checklist-backport-a-pr.md` by PR 09, rewritten by PR 37 after the flip).
- Pre-flip Deno protection (triage A3): from PR 32 a pull request runs `deno-sanity` plus the nightly `deno-nightly`; PR 33 merges only with one green `deno-nightly` and `parity: OK` on its branch (PR 32, "Deno in CI after PR 32").
  Rollout and rollback after the flip (triage A4): one full prerelease soak, revert by default for a P1 in the layer, the runtime switches for user-side script/extension breakage only, the last stable Deno release (target 1.12) as the way back (PR 33, "Risks and rollback"; apply the release correction row of `OPEN-DECISIONS.md`).
- Still open (triage A9–A11; they name owners and thresholds, not plan text, and no plan assumes an answer): who opens the upstream issue with PumasAI on `QuartoAPI.system.connectTcp()`/`spawnDetached()` and whether the process/network interfaces freeze before the answer (A9; read before PR 08 lands, PR 08 "Decisions needed"); an owner each for the packaging readiness gate, the HTTP publishing contract, distribution compliance and the offline promise (A10; the names go in this bullet once decided; read before PRs 16, 29, 33 and 34); the performance baseline and thresholds (A11; set in PR 34, "Decisions needed" 4).
  The `--reverse` backport demo (triage cross-cutting row 2) is owed after PR 10 merges (PR 10, "Follow-up after merge").
- Pins: Deno `v2.9.8` (PR 00a, merged as #15186; 2.9.8 is the minimum secure version), Node `v26.12.0` or newer 26.x, CI on Node 26, `@cliffy/*` 1.3.1 (PR 06), `@b-fuze/deno-dom` 0.1.56 on WASM with a `parseHtml`-time gate of at most 2× the native plugin (PRs 05, 20), `ws` 8.22 (PR 29), `web-tree-sitter` 0.20.2 (PR 20b).
  Fact-checked 2026-10-16 against nodejs.org/dist, nodejs/Release `schedule.json`, `BUILDING.md` at v26.12.0, the v26.x API docs, Deno's `Releases.md`, jsr and the npm registry (triage "cross-cutting" row 1).
- Lockfile target: PR 00b commits `deno.lock` and uses `--frozen` in configure, CI, the dev launchers and the bundle; every import-map edit regenerates and commits the lock.
  The lockfile half landed with #15259: `deno.lock` is committed, configure, the dev launchers, `quarto-bld` and the bundle run frozen, and the update procedure is `QUARTO_UPDATE_DENO_LOCK=1 ./configure.sh` (Windows: `set QUARTO_UPDATE_DENO_LOCK=1`, then `configure.cmd`) with the regenerated lock committed alongside the import-map edit (there is no `update-lock.sh`; PR 00b, "Already on main").
  The bundle gate (cold `DENO_DIR`, `--cached-only`, external-specifier grep, five renders, three OSes) landed with the rest of PR 00b in #15509: `Bundle Test` reports one check per OS.
- Posit Connect keeps a cookie jar (tough-cookie, PR 04).
  Puppeteer launch helpers and the `chromium` tool are deleted, not ported (PR 07).
- `tinitex` is rewritten in Rust as a separate project; PR 39 only removes the `deno compile` build.
- Julia engine: ported upstream (milestone J); no in-tree edit.
  PR 32 may land before the subtree pull with a Julia-only parity allowlist; the pull empties that allowlist.
  The Node port exists: Gordon Woodhull's fork, branch [`q2/node-port`](https://github.com/gordonwoodhull/quarto-julia-engine/tree/q2/node-port) of `PumasAI/quarto-julia-engine` — use that fork until the subtree pull.
  The upstream PR was waiting for quarto-cli #14936 to ship in a stable Quarto 1 release ([PR #15133 comment](https://github.com/quarto-dev/quarto-cli/pull/15133#issuecomment-6300211258), 2026-10-21).
  Quarto 1.11.9 now satisfies that release condition; recheck upstream progress before the subtree pull.
- Test runner: `node:test` or Vitest, decided by Spike V before PR 31 executes.
- Node bundle and tooling: `tools/node-bundle/dist/quarto.mjs`; all Node tooling and the shim are `.mjs`; the root `package.json` has no `"type": "module"`; dev bundles are `package/dist/bin/quarto-dev.mjs` and `quarto-bld.mjs`; dist keeps `bin/quarto.js` plus a `bin/package.json` with `"type": "module"`.
- Node flags set by the launchers (PR 33): `--enable-experimental-regexp-engine
  --max-old-space-size=8192 --stack-trace-limit=100 --use-system-ca
  --use-env-proxy --disable-warning=MODULE_TYPELESS_PACKAGE_JSON`.
- Environment contract (PR 33/34): `QUARTO_NODE`, `QUARTO_NODE_OPTIONS`, `QUARTO_NODE_VERSION`; `NODE_OPTIONS`/`NODE_PATH` are saved into `QUARTO_SAVED_*` for Quarto's own process and restored for children; `QUARTO_DENO*` are ignored or translated with a one-time warning and `QUARTO_DENO` is never aliased to the Node binary; `QUARTO_RUN_RUNTIME=deno` or the project key `script-runtime` selects the Deno tool for `.ts` scripts (PR 35); `QUARTO_RUN_DENO_NOTICE=0` silences the notice (PR 00c, 35).
- Store names after PR 18: project cache `index`, Sass cache `sass-index`; the backend picks the file (`<name>.kv` for PR 18's `Deno.openKv` backend; `<name>.json` for PR 30's JSON backend, the only one on both runtimes from PR 30 on) so Quarto versions on different backends never share a file (PRs 18, 30).
  Quarto 1.11 shipped the earlier KV wrapper and isolation fixes, not PR 18's interface.
  Until PR 30, Deno KV stores also stay per V8 release branch, in a `v8-<v8Branch>` directory (`src/deno_ral/platform.ts`, #15180), because a Deno with a newer V8 writes values an older one cannot read.
- `src/deno_ral/` keeps its name.
  `src/core/puppeteer.ts` keeps its name.
- Ratchet exclusions for the `src` scope (`kSrcExclusions`, PR 02): `src/deno_ral/`, `src/vendor/`, `src/resources/extension-subtrees/`, `src/resources/scripts/`, `src/resources/create/`, `src/webui/quarto-preview/build.ts` (allow-listed until PR 33).
  PR 25 adds an explicit allow-list with reasons for the standalone scripts.
- Landing order for the filesystem, environment and process work: 09 → 10–13 → 14 → 08 → 22.
  The filesystem codemods cover disjoint directories. Generate each on fresh `main` and regenerate the shared ratchet baseline before it lands.
  `tests/asserts.ts` lands in PR 02; tests written by PRs 09 and later use the layer, never raw `Deno.*`.
  A test that must touch a Deno-only object (the `Deno.errors` classes in `tests/unit/ral/errors.test.ts`) writes `Deno.` directly and accepts the `tests` baseline increase; it never reaches it through `globalThis` to stay out of the count.
- Ratchet on pull requests (PR 02c, from #15202, which turned `main` red). Decided 2026-10-27: PR runs fail on any increase that leaves a count above their own `tools/runtime-boundary-baseline.json` (exactly what the push check on `main` will compare), instead of only warning; an increase that still fits because `main` sits below its baseline is a notice; 02c's "everything else is a warning for the maintainer" and its "exit 1 if any error, else 0" no longer hold. Per-line findings stay warnings saying the contributor has nothing to change, plus one `::error` saying a maintainer pushes the baseline update before merging; the remedy is unchanged (update the branch with `main`, `--update-baseline --accept-increase`, push to the PR). Rejected: an acceptance label (the merged tree still carries the old baseline, so `main` fails anyway) and warn-only with a merge checklist (the human step is what failed). A plan whose expected delta raises a count runs `--accept-increase` in its PR (PR 05 already does).
- Code comments in `src/` and `tests/` describe the code as it is now, without plan or PR numbers ("until PR 25", "PR 27 moves this"); what a later PR changes belongs in that PR's plan (decided 2026-10-28, PR 09 review).
- Migration page for script authors: `https://quarto.org/docs/projects/scripts-deno-to-node.html` (PRs 00c, 35; created in quarto-web).
- `tests/run-tests.sh` accepts files only, never directories: plans write `$(find unit/ral -name '*.test.ts')`.
- Plan consolidation (proposed 2026-12-09, to confirm by the maintainer): a plan about to run may be consolidated before step 0, with its `OPEN-DECISIONS.md` rows folded into the plan text and the rows retired (done for 00b, 05 and 18).
  A rewritten plan cites symbols or quoted statements, not line numbers.

### Roles

The migration is executed by a solo maintainer (Chris) plus LLM-driven agents.
The table below maps each role the plans rely on to how it is actually discharged.
The plans refer here rather than to named people.

| Role | Who | What the plans expect |
|---|---|---|
| PR reviewer | Chris | reviews every `rt/*` PR on its own (rule 7); available the same day for the codemod PRs 10–13, 23, 24 and the baseline re-generation they need |
| Maintainer (push, Actions and admin rights on `quarto-dev/quarto-cli`) | Chris | runs every `gh pr create`, `git push` on `quarto-dev/quarto-cli`, `gh workflow run`, `gh label create` (PR 26 Task 7), branch-protection change (PRs 02b, 25, 32, 37, 39), and the nightly CI cost validation of PR 32. Each is a maintainer step of the plan; the handoff rule is in `AGENTS.md` |
| Release manager | Chris | confirms the `v1.12` and `v1.13` cut dates below, declares the 1.13 soak over and the promotion to stable, decides a revert for a P1 in the layer, writes the return-to-Deno release-notes line (target 1.12; PR 33 "Rollout and rollback after the flip"), owns the 1.14 target of PR 37 |
| Spike decider | Chris | ends each spike at its time box, takes the go/no-go from the Results section, reviews the spike-closing PR before it edits plans 27–33 (`SPIKES.md`) |
| Plan coordinator | a fresh LLM session per plan | runs step 0, the wrap-up session after the last executor step (`AGENTS.md`) and the post-merge closeout; removes the conditional lines PR 39 names from plans not yet executed (PR 39 "When to land"), keeps this README's status column current, refreshes a plan before it is executed (step 0 of "How to execute a plan": run `tools/plan-preflight.ts`, check dependencies, read the plan's `OPEN-DECISIONS.md` rows) |
| Plan executor | an LLM agent, at most one plan task per session (`AGENTS.md`) | works the task's checkboxes top to bottom, commits at its commit step, runs the tests the plan names, updates the execution log and stops at the task boundary (or before a maintainer step); the coordinator's wrap-up session then prepares the PR (`AGENTS.md`; the `gh pr create` itself is run by Chris). Any agent tool that follows `AGENTS.md` will do |
| quarto-web author | Chris | creates `docs/projects/scripts-deno-to-node.qmd` before the 1.12 notice ships (PR 00c prints its URL), opens the one quarto-web PR after PRs 33–36 (PR 34 Task 7) |
| External contacts | Chris | the Posit Connect question of PR 04 Decision 1 (answer consumed by PR 04 or a follow-up), the conda-forge feedstock issue of PR 34, the `c4spar/deno-cliffy` issue if Spike #2 (e) fails, the link to the Rust `tinitex` repository for PR 39; PumasAI is A9 |
| Manual verification on a machine the executor lacks | Chris per OS | Windows (PRs 05, 06, 08, 14b, 28), macOS 12 and Apple Silicon (PR 34), a Posit Connect server (PR 04), a browser (PR 16), Shiny with a second host (PR 15), a corporate CA (PR 34). The result is pasted in the PR description; CI on that OS is the evidence when nobody can run it by hand |

### Release calendar (to confirm by the release manager)

The original month estimates from `00-assessment.md` section 7 are retained below; cut dates remain to be confirmed against the corrected release targets.

| Milestone | Exit check | Target | Cut date |
|---|---|---|---|
| Phase 0 done | PR 07 merged (Phase 0 exit check) | end of 2026 | – |
| Phase 1 done, boundary at zero | PR 25 merged, "Phase 1 complete on <date>" written below | March 2027; 1.12 on Deno | before the `v1.12` branch is cut: _date to confirm_ |
| Phase 2 done, Node matrix required | PR 32 merged and its branch protection switched | June 2027 | – |
| Flip shipped in a prerelease | PR 33 merged, first 1.13 prerelease on Node | September 2027; 1.13 | `v1.13` branch cut: _date to confirm_ |
| Deno removed | PR 37 merged | 1.14 | after the 1.13 soak and stable release |

PR 00c merged its notice for 1.12 with the "Starting with Quarto 1.13" text (#15490).
Apply the release correction row of `OPEN-DECISIONS.md` to PRs 33–37.
Revisit these targets if the confirmed cut dates cannot accommodate the gates.

Note of 2026-12-10: Phase 0 has six plan rows left (the 00b remainder, 03–07, with 07 landing as two PRs; 00c merged as #15490, 01 is closed) and 00b has not started, so "end of 2026" for Phase 0 is at risk.
Note of 2026-12-14: 00b merged as #15509; 03–07 are left.
The cut dates are still to confirm.

### Open decisions with an owner (besides A9–A11 above)

The table lives in [OPEN-DECISIONS.md](OPEN-DECISIONS.md), with the commands that print the rows naming one plan.
Plans and older notes that cite README "Open decisions with an owner" mean that file.

## Shared rules and tables

Each rule or table below is written once, in the plan that owns it, and the other plans refer to it by file and section (reconciliation pass of 2026-10-16, bucket B of `TRIAGE-2026-10-16.md`).
Change it in its owner.

- The std boundary rule and `kStdAllowListed`: PR 02, Context (PR 22's inventory table is the source; PR 25, this README and `_TEMPLATE.md` refer to it).
- The runtime residue table (every `Deno.*` or Deno CLI use kept after Phase 1, with its runtime, owner PR, removal PR and gate): PR 25, Context (PRs 24, 33, 35, 36, 37 and 39 refer to it).
- The `deno_ral` vocabulary (env key validation, `exit` draining, the KV file rule, `execPath()`): `_TEMPLATE.md`, "Shared vocabulary".
- The builder contract (`bundle()` inputs, CLI and fixture modes, the interop prelude): PR 26, Interfaces (PRs 20b, 31, 32 and 33 refer to it).
- The resolver scope rule (the import map applies to Quarto's own imports only; an import from inside `node_modules` resolves as Node would, relative to its importer; mapped targets from the root, unmapped bare names from the importer): PR 26, Interfaces, "Resolver scope" (PR 31's import-map hook and vitest plugin state the same rule; PR 33 keeps the plugin).
- The open-flag rule (`openFlagBits()`: numeric `node:fs` flags from Deno's independent options, `O_CREAT` iff `create`, `O_TRUNC` iff `truncate`, `O_APPEND` iff `append`, nothing implied; `writeTextFile` opens with `truncate: !append`) and the one-descriptor-owner rule for `FsFile`: PR 27, Interfaces, "Open flags" and "One descriptor owner" (PR 35's `deno-members.cjs` copies the flag rule, PR 35 Interfaces "Open flags (PR 27's rule, copied)"; triage row 35).
- The child-process rules of the Node layer (per-method stdio defaults, `spawn` inherits and `exec` pipes; `.bat`/`.cmd` through `cmd.exe /e:ON
  /v:OFF /d /c` with `batchCommandLine()`, Rust std's escaping; `128 + n` for a signal exit; Web Streams on the child): PR 28, Interfaces (PR 35's `deno-members.cjs` copies them for `Deno.Command`, PR 35 Interfaces "Child processes (PR 28's rules, copied)"; triage row 35).
- The server lifecycle rule (`shutdown()` waits for a pending bind to settle; each server owns the WebSockets upgraded through it, closes them with 1001 on graceful shutdown and terminates them in the forced path; `Request.signal` and the response body are cancelled when the client is gone): PR 29, Interfaces, "Server lifecycle" (decision A7; `_TEMPLATE.md`'s `http.ts` entry and PR 16's contract refer to it).
- The lock ownership rule for lock directories (`<lock>/owner` written on acquire with pid, host and nonce; a waiter probes the owner with `process.kill(pid, 0)` and breaks a gone owner's lock at once, an unknown owner's by age, a live owner's never; release and the final rename only while the marker still matches; best-effort exclusion over a recomputable cache, said as such): PR 30, Interfaces, "Lock ownership" (decision A6; PR 33's `ensure.mjs` build lock copies it, PR 33 Interfaces "Lock ownership", with `bundle()`'s optional `beforeCommit` input in PR 26's builder contract so the bundle is renamed into place only while held; `_TEMPLATE.md`'s `kv.ts` entry refers to it).
- The leak guarantees of the Node test harness (the per-test timeout is a watchdog for hangs; `runChecked()` in `registerTest` fails a test that leaves a child process, a listening server or a timer open or that calls `exit()`, with `sanitize` mapped onto it as on Deno; the forced exit after a file's last test bounds the run and detects nothing; open files, client sockets and pending fs operations are intentionally undetected on Node): PR 31, Interfaces, "Leak guarantees" (R13; `_TEMPLATE.md`'s `sanitize` entry, `tests/README.md` and `SPIKES.md`'s Spike V refer to it).
- The parity evidence rule (the nightly `parity-compare` job fails before comparing unless every test job it depends on succeeded and every bucket of both runtimes uploaded a readable report; a test is `<file> :: <name>`, `junit.mjs` `caseId` in PR 26, the file read from the report's `file` attribute, `classname` or file suite; a failure on either side is never parity): PR 32, Interfaces, "Parity evidence" (R14; PR 37 deletes the job and keeps `junit.mjs` and `junit-finish.mjs`).
- The CI graph after Deno removal (events, OSes, bucket generation, required check names): PR 37, Context (PR 32 refers to it).
- Spike V scheduling and its inconclusive outcome: `SPIKES.md`, Spike V (after PR 30; PRs 31 and 32 refer to it).
- The Windows coverage table (which POSIX process and preview assertions have a Windows equivalent, through which mechanism, and which have none): PR 14b, Context, "Windows coverage" (PRs 28 and 34 refer to it).
- The supported migration surface matrix, the "not available on Node" table, the version rule for `npm:`/`jsr:` specifiers and the governing-lockfile table: PR 35, Spec, "Supported migration surface" (PRs 00c, 34, 36 and 37 refer to it).
- The dual-runtime combinations table (CLI runtime × script runtime until PR 37, with the executable each uses) and the rule that `src/` spawns Node on `architectureToolsPath("node")` and Deno on `requireDenoToolBinary()`, never on `execPath()`: PR 33, "Dual-runtime combinations until PR 37" (PRs 28, 35, 36, 37 and `_TEMPLATE.md` refer to it).
- The pre-flip Deno protection rule (what protects `main` on Deno between PR 32 and PR 33, and PR 33's merge condition): PR 32, "Deno in CI after PR 32" (PR 33 refers to it).
- Rollout and rollback after the flip (soak, revert by default, what the switches are for, returning to the last stable Deno release): PR 33, "Risks and rollback" (PRs 34 and 37 refer to it); apply the release correction row of `OPEN-DECISIONS.md`.

## How to execute a plan

At step 0, the coordinator runs preflight from the repository root with one plan file. For example:

```bash
quarto run tools/plan-preflight.ts dev-docs/runtime-migration/18-ral-kv.md   # or: node tools/plan-preflight.ts dev-docs/runtime-migration/18-ral-kv.md
```

Preflight flags potential issues with citations, code examples, and commands. It also lists potentially relevant decision rows. It does not type-check or run the examples.
Record each blocking finding and each warning you act on in the execution log before Task 1.

Follow the step-0 reading order in [OPEN-DECISIONS.md](OPEN-DECISIONS.md). Check each plan assumption against `main` and verify that all prerequisites in `**Depends on:**` are merged, applying any corrections to that list. Then complete the manual checks below.
The PR branch does not edit status in this file or in `HANDOFF.md` (decided 2026-12-10, `AGENTS.md`): the open PR is the record that the plan is in progress, and a plan's own status edit, if it has one, is skipped (the rest of that step, such as other files it commits, still runs).
The coordinator sets the row to `merged` during [post-merge closeout](#after-a-pr-merges).

The executor follows the corrections in `OPEN-DECISIONS.md` and the execution log wherever they override the plan. Leave the original instructions unchanged (`AGENTS.md`).

At step 0, also audit the plan's code blocks. For each issue you find, record the corrected instructions in the execution log before Task 1 (use the commands below to follow up on preflight findings or check what it does not cover):

- Every function the plan's code defines (`rg -n 'function \w+' <plan>`) is searched for in `tests/utils.ts`, `tests/verify.ts`, `tests/unit/**/utils.ts` and `src/`; an existing helper is reused, and a helper two new test files need lives in one shared file.
- No code outside `src/deno_ral/` reaches `Deno` indirectly to stay out of the ratchet count: through `globalThis`, `self` or `window`, by destructuring, or through an alias (`const d = Deno`) (`rg -nP '\bglobalThis\b|\bDeno\b(?!\??\.)' <plan>`; `typeof Deno` and prose hits are fine).
  A `Deno.` access the code needs is written as such and the baseline increase is accepted.
- Comments inside code blocks state the current reason only: no plan or PR numbers, no description of what a later PR will change (`rg -n '(//|\*).*\bPR [0-9]' <plan>`; a hit in a shell or YAML block that is not a code comment is fine).
- No code block meant for `src` or `package/src` writes a `Deno.*` call the layer already covers (the keys of `kRalDenoReplacements` in `tools/check-runtime-boundary.ts`: `fs`, `temp` and `errors` since #15418, more with each layer PR).
  The plans of Phase 0 and of the later Phase 1 PRs were written before the codemods: a listing that replaces a whole function or file restores the old call, and the ratchet reports it as an error `--accept-increase` cannot clear.
  Keep the layer import the file has on `main` (`rg -n 'Deno\.[a-zA-Z.]+' <plan>`, then compare each hit that lands in `src` or `package/src` with the file on `main`); a `tests` fixture that needs the raw call keeps it.
- Every mechanical rewrite step (`sed`/`awk` over source files, a shell helper, a hand-written per-file transform; `rg -n '\b(sed|awk|perl)\s|^\w+\(\) \{' <plan>`, which also finds inline commands; skip the prose hits) is checked against the tools that landed since the plan was written (`ls tools/`, `git log --oneline <plan baseline>..main -- tools/`).
  When a tool covers it (the `process` rule of `tools/codemod-deno-ral.ts` for PR 08), compare the tool's dry run with the plan's file list: a match keeps the plan's steps and adds the dry run as a final check; a mismatch is a design gap for the Opus plan pass.
- Check that each caller or site list is complete. Search for the symbol or command with `rg` across `src`, `package`, `tests` and `tools`, including Lua and shell files, and compare the results with the plan's list. Preflight checks citations, not whether any callers are missing (PR 00c missed a Lua caller of `quarto run`).
- For a plan that is not mechanical, trial each new code block on a scratch branch before Task 1: type-check it and run its test.
  Code blocks that did not compile caused every blocking stop so far.

After each task's commit, the reviewer runs a reuse and simplification pass over the task's diff, on top of the plan's own review checklist: the plan checks behaviour, this pass checks the points above on the code as committed.
On the whole branch, in the wrap-up (`AGENTS.md`):

```bash
git diff main...HEAD -- src tests ':!src/deno_ral' | rg -nP '^\+.*(\bglobalThis\b|\bDeno\b(?!\??\.))'   # the layer itself is exempt; typeof Deno and prose hits are fine
git diff main...HEAD -- src tests | rg -n '^\+.*(//|\*).*\bPR [0-9]'
git diff main...HEAD -- tests | rg -n '^\+\s*(export )?(async )?function \w+'   # each name: rg it in tests/ and src/
```

```bash
git fetch upstream   # quarto-dev/quarto-cli; `origin` may be a fork whose `main` lags
git worktree add ../<branch-named-in-the-plan> -b <branch-named-in-the-plan> upstream/main   # rule 7: one worktree per PR
# open the plan, work the checkboxes top to bottom, commit at each commit step
cd tests && QUARTO_TESTS_NO_CONFIG=true ./run-tests.sh --agent <test files named in the plan>
```

PR branches are pushed to `upstream` (`quarto-dev/quarto-cli`), never to a fork, and the PR is opened from there; both are maintainer steps.

Each plan names the tests it adds and the existing tests it must keep green.
When a plan says "Decision needed", the options and a recommendation are in the plan; pick one in the PR description unless a row of `OPEN-DECISIONS.md` names a decider.
A plan that says "decided by Spike #2" or "decided by Spike V" waits for the outcome recorded in `SPIKES.md`.

Actions reserved to the maintainer (see "Roles"): `gh pr create`, `gh pr ready`, `git push` to `quarto-dev/quarto-cli`, `gh workflow run`, `gh label create` and branch-protection changes.
A plan writes each as a `Step N (maintainer):` step (`_TEMPLATE.md`); `AGENTS.md` has the handoff rule and says where execution resumes.
A PR whose completion needs such an action after the merge (the branch-protection changes listed in "Roles") is not marked `merged` until the action is done ([post-merge closeout](#after-a-pr-merges), step 1).

A test that fails on an OS the executor cannot run: CI on that OS is the evidence; the reviewer triages the failure (`dev-docs/debugging-flaky-tests.md`); a test is never disabled, skipped or quarantined to get green; a manual Windows or macOS step the executor cannot do is done by Chris (see "Roles") or, when the plan names a CI job that covers it, trusted to that job with a line in the PR description saying so.

Commits follow the plan's steps as written (a failing-test step followed by its implementation step may leave one red commit; no squash is required).
Changelog: a dependency bump gets a line under `## Dependencies` of `news/changelog-<version>.md` (created by PR 00a); a plan with no user-visible change says `Out: changelog` in its Scope with the reason.

Progress tracking while executing (decided 2026-10-28, from PR 09's run):

- The plan file ends with an "Execution log" section: one entry per task with the commands run and their quoted output; numbers reported anywhere (test counts, ratchet counts, dry-run summaries) are copied from real output.
  The executor ticks the plan's checkboxes as steps complete; the execution-log and checkbox updates fold into each task's own commit.
- Status in a tracker, if the maintainer keeps one, stays in that tracker (HANDOFF "Tracking"); nothing about it is committed.
- A plan may be executed over several sessions: hand off at a task boundary (a commit point) or before a maintainer step (`AGENTS.md`), never elsewhere mid-task.
  To start a fresh session, use: "Continue executing PR NN in worktree `<path>`. Read `dev-docs/runtime-migration/NN-*.md`, its `OPEN-DECISIONS.md` rows and its execution log. Resume at the first unticked step, following the handoff rule in `AGENTS.md`."
  This is how every executor works, with or without sub-agent tooling: the artifacts above replace an orchestrator's memory.

### After a PR merges

The coordinator runs this closeout for each migration PR. Individual plan tasks
record their progress in the plan file and commit it with the task.

1. Fetch `upstream/main`. Verify the GitHub PR is merged, its merge commit is on
   `upstream/main`, and any maintainer actions required for completion are done.
   If any required action is pending, stop here. Leave the row unmarked and
   rerun closeout once all required actions are complete.
2. Close the completed work in the private tracker, if used, with the GitHub PR
   number and merge commit. Check which dependents are ready and which still have
   blockers, and compare with the sequence below.
   Then question the tree itself, not only its readiness. For each unmerged plan that depends on the merged PR, directly or through another plan, or that cites a file or function the PR changed (`rg -lF '<changed path or name>' dev-docs/runtime-migration -g '*.md'`, then keep the plans not marked merged in "The sequence"; the scan also lists merged plans and reviews):
   - Is each remaining "Depends on" edge still a real dependency, and did the merge create one the table lacks (a plan that now relies on a behavior, error code or test this PR changed)?
   - Did the merge change something the plan quotes or assumes (a function body, an exit code, a test it must port)? If so, note a premise review of that plan, run at its step 0, naming the premises.
   - Does the tracker's dependency list still match the table? Fix the tracker if it is wrong.
   Note each changed edge; fix the tracker now, the committed docs in step 3.
3. Branch from the fetched `upstream/main` for the docs follow-up, or reuse the
   follow-up branch if one already exists.
   - Apply what step 2 noted: each changed edge in the sequence table and as an `OPEN-DECISIONS.md` row naming the plan (its `**Depends on:**` header stays unchanged, and step 0 reads the row), and each premise review as an `OPEN-DECISIONS.md` row.
   - Mark the sequence row `merged` and cite the GitHub PR. Update `HANDOFF.md`
     if the merge changes what to work on next or makes an instruction stale.
   - Rebuild the "Startable now" list under "The sequence" from the table: drop the merged PR,
     add each planned row whose dependencies are now all merged, and re-read the ordering notes.
   - Retire resolved rows from `OPEN-DECISIONS.md` and revise
     any that still apply but need updating. Keep the plan's execution log as the
     historical record.
   - If the ratchet baseline changed, record the new counts from the merged
     `tools/runtime-boundary-baseline.json` under "Progress metric".
4. Review the docs diff and hand the branch to the maintainer for publication.
   Report the closeout as pending until the docs update is on `main`.

## The sequence

Startable now (2026-12-14; every dependency merged): 03, 04, 05, 06, 07a, 02b, 39, HL, 17, 18, 19, 20b.

- 03–06 and 07a are on the critical path (Phase 0 exit with 07b, then 20, 25 and 26). Each edits `src/import_map.json` and `deno.lock`, so when one merges the others regenerate the lock on rebase (`QUARTO_UPDATE_DENO_LOCK=1` with `configure`, `OPEN-DECISIONS.md` row "PRs 03, 04, 06, 07, 20 and 20b, every `update-lock.sh` step").
- 20b can start now, but merge it after HL and 19. The plans overlap in `src/deno_ral/fs.ts`, `src/core/log.ts` and the `resources` count.
- 17, 18, 19 and 39 have disjoint code files and can run in parallel worktrees; each regenerates the ratchet baseline on rebase (rule 8).

The post-merge closeout rebuilds this list from the tables (step 3 of "After a PR merges"); the tables govern if the two disagree.

Status values: `planned`, `in progress` (written only by a docs commit on `main` that names the open PR, never on a PR branch), `merged`, `closed` (nothing left to land).
Difficulty: `standard` is the plan header's "Suggested executor: Sonnet", `hard` is "Opus"; the actual executor is any agent tool that follows `AGENTS.md`.

### Phase 0: de-risk dependencies (PR 02 first, then 02c, then 00a → 00b, then 03–06 in parallel, then 07)

Every PR that changes a count lands after 02c; preparing it earlier is fine.

| PR | Plan | What | Depends on | Difficulty | Size | Status |
|---|---|---|---|---|---|---|
| 02 | [02-runtime-boundary-check.md](02-runtime-boundary-check.md) | CI ratchet counting `Deno.*` and direct std imports in five scopes (`src`, `src-js`, `resources`, `package/src`, `tests`); `tests/asserts.ts`; lands first | none | standard | S | merged |
| 02c | [02c-ratchet-pr-delta-and-guidance.md](02c-ratchet-pr-delta-and-guidance.md) | PR runs compare with the base branch; findings name a working replacement or ask the maintainer to accept; `--accept-increase` | 02 | standard | S | merged |
| 02d | [02d-ratchet-counts-indirect-deno.md](02d-ratchet-counts-indirect-deno.md) | The ratchet also counts `Deno?.x`, `globalThis["Deno"]` and a bare `globalThis.Deno` | 02c | standard | S | merged |
| 00a | [00a-deno-bump.md](00a-deno-bump.md) | Deno 2.9.8 security bump (#15186), shipped in Quarto 1.11.9 | 02 | standard | S | merged |
| 00b | [00b-lockfile-and-bundle-gate.md](00b-lockfile-and-bundle-gate.md) | Committed `deno.lock` with `--frozen` (six entrypoints); `tools/check-test-imports.ts` keeps the unlocked tests inside that graph; three-OS bundle gate (cold cache, external-specifier grep, five renders); the lockfile half landed via #15259 and the plan, rewritten on 2026-12-09, covers only the remainder (frozen `deno_std.lock`, the two checks, the gate); merged as #15509 | 02, 00a | hard | M | merged |
| 00c | [00c-quarto-run-deprecation-notice.md](00c-quarto-run-deprecation-notice.md) | One-time notice when `quarto run` or a pre/post-render `.ts` script runs on Deno; `QUARTO_RUN_DENO_NOTICE=0`; merged as #15490 | 02 | standard | S | merged |
| 01 | [01-quick-fixes-from-spike.md](01-quick-fixes-from-spike.md) | Closed, no PR: the `assert`→`with` half landed with PR 00a, the sorted bslib order with PR 12 (#15426), and `tests/unit/ral/fs.test.ts` ("readDirSync and readDir are sorted by name") pins the sorted `readDirSync` that `bslibComponentRules` calls | 02, 00a | standard | S | closed |
| 03 | [03-deps-skypack-to-npm.md](03-deps-skypack-to-npm.md) | Replace every `cdn.skypack.dev` import-map entry with `npm:`; CommonJS bundling proof | 02, 00b | standard | M | planned |
| 04 | [04-deps-deno-land-x-small.md](04-deps-deno-land-x-small.md) | Replace semver, media_types, xmlp, xml, cache, events; cookie jar on tough-cookie | 02, 00b | hard | M | planned |
| 05 | [05-deps-deno-dom-jsr.md](05-deps-deno-dom-jsr.md) | deno_dom from `deno.land/x` to `jsr:@b-fuze/deno-dom` 0.1.56; `parseHtml` timing baseline on the native plugin | 02, 00b | hard | M | planned |
| 06 | [06-deps-cliffy-jsr.md](06-deps-cliffy-jsr.md) | Cliffy 1.0.0-rc.3 to `@cliffy/*` 1.3.1 (62 files) with a table-driven argv characterisation | 02, 00b | hard | L | planned |
| 07 | [07-remove-puppeteer-and-chromium-tool.md](07-remove-puppeteer-and-chromium-tool.md) | Delete the unused puppeteer launch helpers and the deprecated `chromium` tool; std-redirect cleanup; Phase 0 exit check (`rg 'deno\.land\|skypack'` empty outside the allow-list) | 02, 00b for 07a (Tasks 1–5); 03–06 for 07b (Task 6) | hard | M | planned |

### Phase 1: close the runtime boundary (ships on Deno)

| PR | Plan | What | Depends on | Difficulty | Size | Status |
|---|---|---|---|---|---|---|
| 02b | [02b-node-compatible-ts-syntax.md](02b-node-compatible-ts-syntax.md) | `verbatimModuleSyntax`; `import type` codemod (2,067 specifiers in 504 files); enums, parameter properties and `<T>` casts rewritten; `check-ts-syntax.mjs` in CI | 02 | hard | L | planned |
| 08 | [08-ral-process.md](08-ral-process.md) | `deno_ral/process.ts`: spawn/exec interface with `detached`, `killProcess` (group on POSIX, `taskkill /T` tree on Windows), flushing `exit`, `execProcess` on it, 16 direct `Deno.Command` sites, exit/cwd/args/execPath/signals/stdio; the split-UTF-8 decoding fix it waited for is on `main` (#15346); merged as #15435 | 02, 10–13, 14 | hard | L | merged |
| 39 | [39-remove-quarto-latexmk-compile.md](39-remove-quarto-latexmk-compile.md) | Remove the `tinitex` `deno compile` build and the standalone entry (Rust rewrite replaces it); before PR 25, whose zero needs the files gone | 02 | standard | S | planned |
| 09 | [09-ral-fs-and-temp-layer.md](09-ral-fs-and-temp-layer.md) | `deno_ral/fs.ts`, `temp.ts`, `errors.ts` API (`canonicalPathSync`, retyped `FileInfo`), unit tests, and the idempotent ts-morph codemod with `--reverse` (#15223) | 02 | hard | M | merged |
| 22 | [22-std-import-seams.md](22-std-import-seams.md) | `colors.ts`, `flags.ts`, base64 seams; table of std modules with internal `Deno.*` and their owner (PR 20b); merged as #15448 | 08 | standard | S | merged |
| 10 | [10-codemod-fs-core.md](10-codemod-fs-core.md) | Run the fs/temp codemod on `src/core`, `src/quarto-core`, `src/config` (57 files), and add fs/temp/error replacement hints to the ratchet (#15418) | 09 | standard | L | merged |
| 11 | [11-codemod-fs-command.md](11-codemod-fs-command.md) | Codemod on `src/command` (43 files; #15423) | 09 | standard | L | merged |
| 12 | [12-codemod-fs-project-format.md](12-codemod-fs-project-format.md) | Codemod on `src/project`, `src/format` (51 files; #15426) | 09 | standard | L | merged |
| 13 | [13-codemod-fs-rest.md](13-codemod-fs-rest.md) | Codemod on `src/execute`, `src/publish`, `src/tools`, `src/extension`, `src/preview`, `src/inspect`, `src/render` (35 files; standalone TS under `src/resources` and `src/webui` stays; #15427) | 09 | standard | M | merged |
| 14 | [14-ral-env.md](14-ral-env.md) | `deno_ral/env.ts` and codemod of the `Deno.env` uses in `src/` (56 files; `src/core/performance/metrics.ts` left to PR 25 Task 6; #15429) | 02, 09, 10–13 | standard | L | merged |
| HL | [HL-test-harness-leak-repair.md](HL-test-harness-leak-repair.md) | Test harness leak repair: clear the timeout timer of `unitTest` (120 s unless the test sets `timeout`) in `tests/test.ts`, close the leaked file, enable the Deno test sanitizers; standalone PR (decided 2026-11-17) | 02 | standard | S | planned |
| 14b | [14b-coverage-first.md](14b-coverage-first.md) | Tests before the rewrites: preview reload end-to-end (document and website project, three OSes), Jupyter daemon reuse, `inspect` through a pipe, process-group kill (POSIX) and `taskkill /T` tree kill (Windows); merged as #15453 | 02, 08, 09 | hard | S | merged |
| 15 | [15-ral-net-async-ports.md](15-ral-net-async-ports.md) | `deno_ral/net.ts`; async port probing; Jupyter kernel transport; Shiny control server on localhost | 08, 09, 14b, HL | hard | M | planned |
| 16 | [16-ral-http.md](16-ral-http.md) | `deno_ral/http.ts` with `listening`; preview server, dev server, axe server on it | 15, 08, 14b, HL | hard | M | planned |
| 17 | [17-ral-watch.md](17-ral-watch.md) | `deno_ral/watch.ts`; polling watcher and serve watcher on it | 09, 14b | standard | S | planned |
| 18 | [18-ral-kv.md](18-ral-kv.md) | `deno_ral/kv.ts` with backend-named stores and cross-process contract; project cache and Sass cache on it | 09, 08 | hard | M | planned |
| 19 | [19-ral-platform-main-permissions.md](19-ral-platform-main-permissions.md) | `platform.ts` with real `runtime()` detection, `main.ts`, `Deno.permissions` → warning-only probe, version/consoleSize/inspect/uid | 08, 09 | standard | M | planned |
| 20 | [20-remove-deno-dom-ffi.md](20-remove-deno-dom-ffi.md) | Drop the native deno_dom plugin from code, packaging, launchers, conda, docs; gated on `tools/parsehtml-gate.sh` (≤ 2× native, three OSes) | 05, 00b, 14, 02 | hard | M | planned |
| 20b | [20b-hidden-deno-uses.md](20b-hidden-deno-uses.md) | `tree-sitter-deno.js` → `web-tree-sitter`; `graphviz-wasm.js`; deno-cri JS; `onFileRead` hook for `metrics.ts`; own `FileHandler`; dotenv parser | 02, 08, 09, 14 | hard | M | planned |
| 23 | [23-codemod-tests.md](23-codemod-tests.md) | Codemod `tests/`; `tests/harness.ts` adapter around `Deno.test`; assertions through `tests/asserts.ts` | 02, 08, 09, 14, 19, 22, HL | hard | L | planned |
| 24 | [24-codemod-package-src.md](24-codemod-package-src.md) | Codemod `package/src`; `Deno.run` → `exec`; remaining Deno CLI calls listed for PR 33 | 02, 08, 09, 14, 19, 22 | standard | M | planned |
| 25 | [25-boundary-zero-and-monkey-patch-removal.md](25-boundary-zero-and-monkey-patch-removal.md) | Delete `core/deno/monkey-patch.ts` and `original-real-path.ts`; types sweep (former PR 21); comment sweep; standalone-script allow-list; hidden-dependency inventory and the runtime residue table (owners and gates for every remaining `Deno.*` or Deno CLI use); ratchet to zero and required | 04, 07, 08–20, 20b, 22–24, 39 | standard | M | planned |
| J | milestone, no plan | Julia engine ported upstream against the PR 08/09 engine API; subtree pulled; Julia entries leave the PR 32 allowlist (PR 32 does not wait for J); PRs 08 and 09 deliver only their public interfaces; the port exists on Gordon Woodhull's fork (`gordonwoodhull/quarto-julia-engine` branch `q2/node-port`, to use until the pull). The wait for #14936 to ship stable is satisfied by 1.11.9; recheck upstream progress. Gordon Woodhull owns the port and the maintainer pulls the subtree; the `connectTcp`/`spawnDetached` API question of PR 36 Decisions needed 1 stays open | 08, 09, upstream | – | – | in progress (fork) |

### Phase 2: Node implementations, still running on Deno

| PR | Plan | What | Depends on | Difficulty | Size | Status |
|---|---|---|---|---|---|---|
| 26 | [26-node-build-job.md](26-node-build-job.md) | Node bundler (import map scoped to first-party importers) and `.mjs` shim from `spike/`, root `package.json`, `check-shim.mjs` over bundle and resources, real-Node run of `tests/unit/ral` per PR with `known-failures.json`, `junit.mjs` (cases by file and name), render job | 03–07, 20b, 23 (01's fixes are on `main`) | hard | M | planned |
| S2 | [SPIKES.md](SPIKES.md) | Spike #2 (one week): `node:` bundle on Deno 2.9, `node:http`+`ws` upgrade, `fs.watch`, process groups and `.bat` quoting, Cliffy prompts on Node, `--use-env-proxy` | 26 | hard | – | planned |
| 27 | [27-ral-fs-on-node-apis.md](27-ral-fs-on-node-apis.md) | `fs.ts`/`temp.ts`/`errors.ts` on `node:fs`; `canonicalPathSync` on `realpathSync.native`; `walk`/`expandGlob` without `@std/fs`; the open-flag rule (`openFlagBits`) and the one-owner `FsFile` | 20b, 25, 26, S2 | hard | L | planned |
| 27b | [27b-ral-platform-env-tar-log-on-node.md](27b-ral-platform-env-tar-log-on-node.md) | `platform.ts`, `env.ts`, `tar.ts`, `log.ts` FileHandler on `node:` | 14, 19, 20b, 25, 26, 27 | standard | S | planned |
| 28 | [28-ral-process-on-node-apis.md](28-ral-process-on-node-apis.md) | `process.ts` on `node:child_process`; BatBadBut-safe batch quoting; draining `exit`; `taskkill /T` | 14b, 25, 26, 27b, S2 | hard | M | planned |
| 29 | [29-ral-net-http-watch-on-node-apis.md](29-ral-net-http-watch-on-node-apis.md) | `net.ts`, `http.ts` (with `ws`; the server lifecycle rule: bind states, owned WebSockets, cancellation), `watch.ts` (recreated-root and polling fallback) on Node APIs | 14b, 25, 26, 27b, S2 | hard | M | planned |
| 30 | [30-ral-kv-on-node.md](30-ral-kv-on-node.md) | `kv.ts` on a locked JSON file (`<name>.json`), per-key merge, both runtimes; the lock ownership rule (owner marker, liveness probe, guarded release) | 18, 25, 26, 27b | hard | S | planned |
| 27x–30x | fix PRs, no plan | Correctives for the "runtime gaps" Spike V rule 0 records against PRs 27, 27b, 28, 29, 30 (a test failing on both runners in a `node:` body of the layer); one PR per gap, branch `rt/NN-fix-<gap>`, its own `node-unit` run shows the fix; none if the spike records no gap | SV | hard | S | planned |
| SV | [SPIKES.md](SPIKES.md) | Spike V (two days): Vitest vs `node:test` on ten files after the layer is on `node:` APIs; decision rule with an inconclusive outcome | 02b, 27, 27b, 28, 29, 30 | hard | – | planned |
| SV-rerun | [SPIKES.md](SPIKES.md) | One-day re-run of Spike V (files 1–9) after the 27x–30x fixes, only when the spike was inconclusive (rule 4); records the definitive runner | 27x–30x | hard | – | planned |
| 31 | [31-test-harness-on-node.md](31-test-harness-on-node.md) | `tests/harness.ts` on the chosen runner; `run-tests-node.sh`; `run-parallel-tests.mjs`; `testArgs()`; leak guarantees (`runChecked()`, per-test timeout, forced exit) | 02b, 23, 26, 27–30, HL, SV (SV-rerun before PR 32 Task 6 when inconclusive) | hard | L | planned |
| 32 | [32-node-ci-required.md](32-node-ci-required.md) | Bucketed Node matrix (Linux, Windows per PR; macOS nightly) required; prerequisite-aware parity by file and name, computed only from complete evidence (green jobs, every bucket reported, failures counted); allowlist empty except Julia until J; Deno matrix to nightly plus `deno-sanity`; `merged` only after one nightly `parity: OK` on `main` and the maintainer's branch-protection switch | 14b, 27, 27b, 28–31 (J is not a hard prerequisite: PR 32 may merge with the Julia allowlist non-empty, PR 36 Context) | hard | M | planned |

### Phase 3: flip the runtime, then remove Deno

| PR | Plan | What | Depends on | Difficulty | Size | Status |
|---|---|---|---|---|---|---|
| 33 | [33-build-tooling-node.md](33-build-tooling-node.md) | CLI launchers (shell, batch, Rust) run Node; Deno kept as a tool; `quarto install deno`; `quarto-bld` and `prepare-dist` on Node; `tsc`; environment contract; `ensure.mjs` dev bundles under an owned lock (PR 30's rule); Deno CLI dev utilities off `deno info`/`fmt`/`check`; `QUARTO_RUNTIME` if S2 passes, with the dual-runtime combinations table | 32, 00b, 20b | hard | L | planned |
| 34 | [34-installers-and-check.md](34-installers-and-check.md) | Installers ship Node with Node's entitlements and OS minimums; `quarto check` Node row; conda; the 17-row runtime contract table with tests; docs | 33 | hard | M | planned |
| 35 | [35-user-scripts-compat.md](35-user-scripts-compat.md) | `.ts` scripts run on Node by default (per-file esbuild compile, on-demand `Deno` shim whose writes and `Deno.Command` copy PR 27's and PR 28's rules, 34 `stdlib/*` bundles); `QUARTO_RUN_RUNTIME` / `script-runtime` selects the Deno tool; the supported migration surface matrix and the version rule; `juice.ts` and `ast-diagram` on Node APIs | 33, 31, 00c | hard | L | planned |
| 36 | [36-build-ts-extension-node.md](36-build-ts-extension-node.md) | `build-ts-extension` on esbuild with the default import map served on Node (`path`/`log`/`fs` as `@quarto/std-*` packages from PR 35's builder); `package.json` `quarto.build` governs, a `package.json` without it hides no legacy `deno.json`; warning for prebuilt engines that reference `Deno.` | 33, 35 | hard | M | planned |
| 37 | [37-ci-switch-and-deno-removal.md](37-ci-switch-and-deno-removal.md) | Stop downloading Deno; remove `QUARTO_RUNTIME`, the nightly Deno matrix, vendoring, `deno.jsonc`, `deno_std`, `deno.lock`; backport checklist step; dev-docs updates | 33–36, 39 | standard | M | planned |
| 38 | [38-lint-format-typecheck-tooling.md](38-lint-format-typecheck-tooling.md) | `dprint` (Deno-parity config) and `oxlint` (61 matching rules) on `src/`; drop `@types/deno` | 37 | standard | M | planned |

## Dependency graph

Use the sequence tables to schedule work. The diagram shows the original dependency graph.

```
02 ──┬─ 00a ─ 00b ─┬─ 03 ─┐
     ├─ 00c        ├─ 04 ─┤
     ├─ 01 (closed)├─ 05 ─┼─ 07 ──────────────────┐        (Phase 0)
     ├─ 02b        └─ 06 ─┘                       │
     ├─ 08 ─┬─ 22 ─┬─ 10 11 12 13 ─ 14 ─┐         │
     │      │      │                    │         │
     ├─ 09 ─┤      ├─ 23  24            │         │
     │      ├─ 14b ─┬─ 15 ─ 16          │         │        (Phase 1)
     │      ├─ 17   ├─ 18   19          │         │
     │      ├─ 20b ─┘       05 ─ 20     │         │
     │      ├─ 39 (latexmk build)       │         │
     │      └─ J (Julia upstream)       │         │
     └──────────────── 25 <─────────────┴─────────┘
                        │
          03–07 20b 23 ─ 26 ─ S2 ─── 27 ─ 27b ─── 28 29 30 ─┬─ SV ─ 31 ─┐
                                                            │           │      (Phase 2)
                                              14b, (J) ─────┴─────────── 32      (27x–30x and SV-rerun sit between SV and 31 when Spike V records gaps)
                                                            │
                                                   00b 20b ─┤
                                                            │
                                            33 ─ 34  35 ─ 36 │      (Phase 3)
                                                     └─ 37 ─ 38
```

Edges that cross phases: 05 → 20 (timing baseline); 20b → 26, 27, 33 (shim members, tree-sitter in the bundle); 14b → 28, 29, 32 (the end-to-end gates); 02b → 31, 35 (type-only imports); 00b → 33 (bundle gate); 00c → 35 (notice); S2 → 33 and 37 (`QUARTO_RUNTIME`); J → 32 (allowlist; soft, see row 32); 39 → 25 (zero needs the `deno compile` files gone) and 37.
Additional prerequisites discovered after planning: harness leak repair (row HL) → 15, 16, 23 and 31. PR 01 is closed (row 01), so 00a → 01 and 01 → 26 no longer apply. PR 00b is merged (#15259, then #15509), so 03–06 and 07a have no unmerged dependency.
The split-UTF-8 decoding fix that PR 08 waited for is merged (#15346).
The sequence rows and open-decisions table govern these prerequisites alongside the original graph.
PR 39 needs only PR 02. PR 07 splits into 07a (after 00b) and 07b (after 03–06).
Every remaining `Deno.*` or Deno CLI use after Phase 1 has an owner and a gate in PR 25's runtime residue table.

## Progress metric

The PR 02 ratchet prints the current counts.
Baseline as measured by the reworked PR 02 script (2026-10-15, `main` at `b86f98d`):

| Scope | `Deno.*` sites | Direct std imports (files) |
|---|---|---|
| `src` (`.ts` outside `kSrcExclusions`) | 992 | 49 |
| `src-js` (`.js` under `src/`, excluding `src/resources`) | 7 | 0 |
| `resources` (runtime-loaded `src/resources/**`) | 10 | 1 |
| `package/src` | 240 | 3 |
| `tests` (excluding `tests/docs`) | 814 | 165 |

Counts on `main` at `1d80652` (2026-11-16, `tools/runtime-boundary-baseline.json`): `src` 992 / 49, `src-js` 7 / 0, `resources` 12 / 1, `package/src` 241 / 3, `tests` 775 / 176.
Baseline on `main` after #15418 (`1c129ffe`, 2026-11-24): `src` 821 / 49, `src-js` 7 / 0, `resources` 12 / 1, `package/src` 241 / 3, `tests` 774 / 176.
Baseline on `main` after #15423 (`2f262e6e8`, 2026-11-25): `src` 670 / 49 (151 fewer Deno calls); the other scopes are unchanged.
Baseline on `main` after #15426 (`330120538`, 2026-11-25): `src` 507 / 49 (163 fewer Deno calls); the other scopes are unchanged.
Baseline on `main` after #15427 (`c3e91773a`, 2026-11-26): `src` 384 / 49 (123 fewer Deno calls); the other scopes are unchanged.
Baseline on `main` after #15429 (`6c6123b94`, 2026-11-27): `src` 219 / 49 (165 fewer Deno calls); the other scopes are unchanged.
Baseline on `main` after #15435 (`b234c0c17`, 2026-12-01): `src` 85 / 49 (134 fewer Deno calls), `package/src` 207 / 3 (34 fewer), `tests` 775 / 176 (one more: the accepted `launcher-arguments` fixture that keeps a direct `windowsRawArguments` call); `src-js` and `resources` are unchanged.
Baseline on `main` after #15448 (`b48cdac30`, 2026-12-02): `src` 85 / 8 (41 fewer std-import files), `package/src` 207 / 0 (3 fewer); the other scopes are unchanged.
Baseline on `main` after #15490 (`61b9d4e18`, 2026-12-10): `src` 87 / 8 (two more), `tests` 776 / 176 (one more): the boundary check counts the prose `Deno.` in PR 00c's notice strings and its unit test (`OPEN-DECISIONS.md`, PR 25 row); the other scopes are unchanged.
Baseline on `main` after #15509 (`adcd28293`, 2026-12-14): `tests` 776 / 173 (3 fewer std-import files: the four `tests/smoke/inspect` tests import `assertObjectMatch` from `tests/asserts.ts`, and one of them still imports `testing/asserts`); the other scopes are unchanged.

The std column counts files with a direct std import that the std boundary rule does not allow-list (PR 02); 13 `src` files and 1 `package/src` file import allow-listed seams only and are not counted.
Zero in `src`, `src-js` and `package/src`, and an explicit allow-list for `resources`, is the exit criterion of Phase 1 (PR 25).
`tests` reaches zero in PR 23.
