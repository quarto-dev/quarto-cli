/*
 * plan-preflight.ts
 *
 * Mechanical part of "step 0" for a runtime-migration plan
 * (dev-docs/runtime-migration/README.md, "How to execute a plan"). Read-only.
 *
 * Usage (from anywhere; the repository root is derived from this file, or --root):
 *   quarto run tools/plan-preflight.ts dev-docs/runtime-migration/17-ral-watch.md
 *   node tools/plan-preflight.ts <plan.md> [--json] [--full-rows] [--root <dir>]
 * Exit code: 0 when no blocking finding, 1 otherwise, 2 on a usage error.
 *
 * Checks, and the heuristics behind them (all line-based, no markdown parser):
 * - The plan is read up to its "## Execution log" heading: the log quotes real output.
 * 1. citations: a backticked span that is exactly `path`, `path:N`, `path:N-M` or
 *    `path:N,M-P` with a repository path (kRoots). A short form such as
 *    `core/watch.ts:12` resolves when exactly one full path cited in the plan ends
 *    with it. Reported: missing path, line beyond EOF. A missing path is blocking when
 *    cited with a line or on a "Create:/Modify:/Files:" line, a warning otherwise, and
 *    a warning when a "Create:" line of another plan in that directory has it. It is "created
 *    by plan" when it appears on a prose line with a creation word (kCreateRe) or on
 *    a shell line that creates or stages files (kCreateCmdRe), or lies under such a path.
 *    Quoted code: the backticked span right before the citation when "at"/"in"/"on"
 *    joins them, else right after it (only ": ", " (" or ", " between them). Its
 *    longest fragment between "..." is searched, whitespace collapsed, at each cited
 *    line: same / moved (nearest line that has it) / not found (stale or a paraphrase).
 * 2. deno: in ts/js blocks and added lines of diff blocks. A block's destination is
 *    the last repository path backticked between its step heading and its fence, else
 *    the "Create:"/"Modify:" entry of the task whose basename is in the step title or
 *    in the block's header comment, else the task's files when they share one scope. `Deno.x` covered by
 *    kRalDenoReplacements (read from tools/check-runtime-boundary.ts with a regex,
 *    see parseCoveredKeys; that file cannot be imported under Node) is blocking in
 *    src and package/src (not under kNoRalImportPaths), a warning when the destination
 *    is unknown. An indirect `Deno` (kIndirectDenoRe, not on a comment line) is a warning. The
 *    `Deno.` count per scope is printed: the ratchet counts it even in strings.
 * 3. pr-comments: a comment in a non-shell code block that names a PR.
 * 4. shell: fenced shell lines (continuations joined) and the inline code spans of "Run:" and
 *    checkbox lines (running prose is skipped).
 * 5. release: `changelog-X.Y.md` and "Quarto X.Y" against QUARTO_VERSION (report only).
 * 6. decisions: the rows of OPEN-DECISIONS.md for the plan id (its four rg patterns).
 *
 * Limits: it does not compile or run code blocks, does not check counts, and cannot
 * tell a stale line number when the plan quotes no code next to it.
 *
 * Copyright (C) 2026 Posit Software, PBC
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import process from "node:process";

export type Severity = "blocking" | "warning" | "info";
export interface Finding {
  check: string;
  severity: Severity;
  line: number; // 1-based plan line, 0 when the finding is not tied to one
  message: string;
}
export interface Block {
  lang: string;
  start: number; // plan line of the first content line
  lines: string[];
  step: string; // title of the enclosing step or heading
  dest: string; // destination path, "" when unknown
}
export interface Plan {
  lines: string[]; // up to the execution log
  blocks: Block[];
  prose: { line: number; text: string; step: string }[];
}
/** File access, injected so the checks are pure. Paths are repository-relative. */
export interface Repo {
  read(path: string): string | undefined;
  isDir(path: string): boolean;
}

const kRoots =
  "src|tests|package|tools|\\.github|dev-docs|news|\\.claude|llm-docs";
const kPath =
  `(?:(?:${kRoots})/[\\w@.+/-]*[\\w/-]|configuration|deno\\.jsonc|deno\\.lock)`;
const kPathRe = new RegExp(`(?<![\\w./-])${kPath}`, "g");
const kLines = "\\d+(?:[-–]\\d+)?(?:,\\s?\\d+(?:[-–]\\d+)?)*";
const kCitationRe = new RegExp(`^(${kPath})(?::(${kLines}))?$`);
const kShortCitationRe = new RegExp(`^([\\w@.+/-]+\\.\\w+):(${kLines})$`);
const kSpanRe = /`([^`]+)`/g;
const kCreateRe =
  /\b(creates?d?|new (file|module|test|script|workflow|directory|fixture)|generated?|renamed? to|moved? to)\b/i;
const kCreateCmdRe = /\b(git (add|mv)|touch|mkdir|cp|mv|tee)\b|>\s*\S/;
const kGoneRe =
  /\b(deletes?d?|removes?d?|does not exist|no longer exists?|absent|gone|git rm)\b/i;
const kIgnoredPaths = ["package/dist", "src/vendor", "package/pkg-working"]; // build output
const kShellLangs = [
  "bash",
  "sh",
  "shell",
  "console",
  "zsh",
  "powershell",
  "pwsh",
  "cmd",
  "bat",
];
const kCodeLangs = [
  "ts",
  "typescript",
  "tsx",
  "js",
  "javascript",
  "mjs",
  "cjs",
];
const kFilesLineRe =
  /^\s*([-*] (Create|Modify|Delete|Test|Rename)\b|\*\*Files:?\*\*:? *`)/;
const kCommentLineRe = /^\s*(\/\/|\/\*|\*)/;
// `globalThis.Deno`, `globalThis as { Deno?: ... }`, `= Deno;`, `f(Deno)`, `Deno[...]`, `Deno?: {`, `self.Deno`
const kIndirectDenoRe =
  /\bglobalThis\b[^;]{0,40}\bDeno\b|[=(,]\s*Deno\s*[;,)\]]|\bDeno\s*(\?:|\[)|\b(self|window)\??\.Deno\b/;
const kStepRe = /^\s*(?:[-*] \[[ xX]\] )?\*\*Step [^*]*\*\*|^#{1,4} /;

/** The line without its code spans: a path such as src/command/create/cmd.ts is not a creation word. */
function words(text: string): string {
  return text.replace(kSpanRe, "");
}

function pathsIn(text: string): string[] {
  return [...text.matchAll(kPathRe)].map((m) => m[0]);
}

/** Splits a plan into prose lines and fenced blocks, each with its step title and destination. */
export function parsePlan(text: string): Plan {
  let lines = text.split(/\r?\n/);
  const logAt = lines.findIndex((l) => /^## Execution log\b/.test(l));
  if (logAt >= 0) lines = lines.slice(0, logAt);
  const plan: Plan = { lines, blocks: [], prose: [] };
  let step = "", lastPath = "", taskFiles: string[] = [];
  let fence = "", block: Block | undefined;
  lines.forEach((text, i) => {
    const open = /^\s*(`{3,}|~{3,})\s*([\w+-]*)/.exec(text);
    if (block) {
      if (
        open && open[1][0] === fence[0] && open[1].length >= fence.length &&
        !open[2]
      ) {
        block.dest = lastPath || destFromNames(block.step, taskFiles) ||
          destFromNames(block.lines.slice(0, 4).join("\n"), taskFiles) ||
          (new Set(taskFiles.map(scopeOf)).size === 1 ? taskFiles[0] : "");
        plan.blocks.push(block);
        block = undefined;
      } else {
        block.lines.push(text);
      }
      return;
    }
    if (open) {
      fence = open[1];
      block = {
        lang: open[2].toLowerCase(),
        start: i + 2,
        lines: [],
        step,
        dest: "",
      };
      return;
    }
    if (kStepRe.test(text)) {
      step = text.replace(/^[\s#*-]*(\[[ xX]\] )?|\*\*/g, "").trim();
      lastPath = "";
      if (/^#{1,3} /.test(text)) taskFiles = [];
    }
    const spans = [...text.matchAll(kSpanRe)].map((m) =>
      kCitationRe.exec(m[1])?.[1] ?? ""
    );
    const cited = spans.filter((p) => p !== "");
    if (kFilesLineRe.test(text)) {
      taskFiles.push(...cited);
    } else if (cited.length > 0) {
      lastPath = cited[cited.length - 1];
    }
    plan.prose.push({ line: i + 1, text, step });
  });
  return plan;
}

/** The one task file whose basename stands alone in `text` (a step title, a block's header comment). */
function destFromNames(text: string, taskFiles: string[]): string {
  const name = (f: string) =>
    basename(f).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const hits = taskFiles.filter((f) =>
    new RegExp(`(^|[\\s/*\`])${name(f)}($|[\\s\`:])`, "m").test(text)
  );
  return hits.length === 1 ? hits[0] : "";
}

/** The ratchet scope a path counts in: "layer" is src/deno_ral (exempt), "other" is not a code scope. */
export function scopeOf(path: string): string {
  if (path === "") return "unknown";
  if (path.startsWith("src/deno_ral/")) return "layer";
  if (path.startsWith("package/src/")) return "package/src";
  if (path.startsWith("tests/") && !path.startsWith("tests/docs/")) {
    return "tests";
  }
  if (
    path.startsWith("src/") && !/^src\/(resources|vendor|webui)\//.test(path)
  ) return "src";
  return "other";
}

// ---- 1. citations --------------------------------------------------------------------------

function norm(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** Where `quote` is, relative to the cited 1-based range: same, the nearest other line, or -1. */
export function locateQuote(
  fileLines: string[],
  from: number,
  to: number,
  quote: string,
): "same" | number {
  const fragment =
    quote.split(/\.{3}|…/).map(norm).sort((a, b) => b.length - a.length)[0];
  const has = (n: number) => norm(fileLines[n - 1] ?? "").includes(fragment);
  let best = -1;
  for (let n = 1; n <= fileLines.length; n++) {
    if (!has(n)) continue;
    if (n >= from && n <= to) return "same";
    if (best < 0 || Math.abs(n - from) < Math.abs(best - from)) best = n;
  }
  return best;
}

export interface CitationStats {
  checked: number;
  same: number;
  moved: number;
  notFound: number;
}

/** `elsewhere` maps a path to the id of another plan that creates it (see createdByOtherPlans). */
export function checkCitations(
  plan: Plan,
  repo: Repo,
  stats?: CitationStats,
  elsewhere: Record<string, string> = {},
): Finding[] {
  const findings: Finding[] = [];
  const add = (severity: Severity, line: number, message: string) =>
    findings.push({ check: "citations", severity, line, message });
  const created = new Set<string>();
  const full = new Set<string>(), missing = new Set<string>();
  for (const { text } of plan.prose) {
    if (kCreateRe.test(words(text))) {
      pathsIn(text).forEach((p) => created.add(p));
    }
    pathsIn(text).forEach((p) => full.add(p));
  }
  for (const block of plan.blocks.filter((b) => kShellLangs.includes(b.lang))) {
    block.lines.filter((l) => kCreateCmdRe.test(l)).forEach((l) =>
      pathsIn(l).forEach((p) => created.add(p))
    );
  }
  const isCreated = (path: string) =>
    [...created].some((c) => path === c || path.startsWith(c + "/"));
  for (const { line, text } of plan.prose) {
    const spans = [...text.matchAll(kSpanRe)];
    spans.forEach((span, i) => {
      let match = kCitationRe.exec(span[1]);
      if (!match) {
        const short = kShortCitationRe.exec(span[1]);
        const owners = short
          ? [...full].filter((p) => p.endsWith("/" + short[1]))
          : [];
        if (!short || owners.length !== 1) return;
        match = [span[1], owners[0], short[2]] as unknown as RegExpExecArray;
      }
      const [, path, spec] = match;
      if (kIgnoredPaths.some((p) => path.startsWith(p))) return;
      if (stats) stats.checked++;
      const content = repo.isDir(path) ? "" : repo.read(path);
      if (content === undefined) {
        if (missing.has(path)) return;
        missing.add(path);
        if (isCreated(path)) {
          add("info", line, `${path}: missing, created by plan`);
        } else if (kGoneRe.test(words(text))) {
          add(
            "warning",
            line,
            `${path}: missing (the line mentions a removal or an absence)`,
          );
        } else if (elsewhere[path]) {
          add(
            "warning",
            line,
            `${path}: missing, created by plan ${
              elsewhere[path]
            } (has it landed?)`,
          );
        } else if (spec || kFilesLineRe.test(text)) {
          add(
            "blocking",
            line,
            `${path}: path missing and not created by the plan`,
          );
        } else {add(
            "warning",
            line,
            `${path}: path missing (cited without a line: another package's file, a fixture name, or stale)`,
          );}
        return;
      }
      if (!spec || repo.isDir(path)) return;
      const fileLines = content.split(/\r?\n/);
      const sites = spec.split(/,\s?/).map((s) => s.split(/[-–]/).map(Number));
      if (sites.some((s) => s[s.length - 1] > fileLines.length)) {
        add(
          "warning",
          line,
          `${path}:${spec}: line beyond EOF (file has ${fileLines.length} lines)`,
        );
      }
      // the quoted code: the previous span when followed by at/in/on, else the next one when adjacent
      const next = spans[i + 1], prev = spans[i - 1];
      const after = next
        ? text.slice(span.index + span[0].length, next.index)
        : "";
      const before = prev
        ? text.slice(prev.index + prev[0].length, span.index)
        : "";
      const quote = /^\s*(at|in|on)\s*$/.test(before)
        ? prev[1]
        : /^[\s:(,=]{1,3}$/.test(after)
        ? next[1]
        : "";
      if (
        quote.length < 4 || pathsIn(quote).length > 0 ||
        kShortCitationRe.test(quote)
      ) return;
      const moved: string[] = [], lost: string[] = [];
      for (const site of sites) {
        const where = locateQuote(
          fileLines,
          site[0],
          site[site.length - 1],
          quote,
        );
        if (where === "same") {
          if (stats) stats.same++;
        } else if (where > 0) {
          if (stats) stats.moved++;
          moved.push(`${site.join("-")} -> ${where}`);
        } else {
          if (stats) stats.notFound++;
          lost.push(site.join("-"));
        }
      }
      const q = `quoted \`${clip(quote, 50)}\``;
      if (moved.length > 0) {
        add(
          "warning",
          line,
          `${path}: ${q} moved (nearest line that has it): ${moved.join(", ")}`,
        );
      }
      if (lost.length > 0) {
        add(
          "warning",
          line,
          `${path}:${
            lost.join(",")
          }: ${q} not found in the file (stale or a paraphrase)`,
        );
      }
    });
  }
  return findings;
}

function clip(text: string, max: number): string {
  return text.length > max ? text.slice(0, max - 1) + "…" : text;
}

// ---- 2. Deno.* in code blocks, 3. PR comments ----------------------------------------------

/** The keys of kRalDenoReplacements, extracted from the source text of tools/check-runtime-boundary.ts:
 * object keys (`name: {`, `"a.b": "x"`), the string arrays passed to ralReplacements(), and the
 * `[...].map((name) => [\`prefix${name}\``, ...])` form. Returns [] when the constant is not found. */
export function parseCoveredKeys(source: string): string[] {
  const start = source.indexOf("export const kRalDenoReplacements");
  const open = source.indexOf("= {", start);
  const end = source.indexOf("\n};", open);
  if (start < 0 || open < 0 || end < 0) return [];
  const keys: string[] = [];
  const strings = (text: string) =>
    [...text.matchAll(/"([\w.]+)"/g)].map((m) => m[1]);
  const body = source.slice(open + 3, end)
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(
      /\[([^\]]*)\]\s*\.map\(\(name\) => \[\s*`([^`$]*)\$\{name\}`/g,
      (_all, names, prefix) => {
        keys.push(...strings(names).map((name) => prefix + name));
        return "";
      },
    )
    .replace(/([:+]\s*)"(?:[^"\\]|\\.)*"/g, '$1""'); // values and hint continuations, never keys
  for (
    const m of body.matchAll(/(?:^|[{,])\s*(?:"([\w.]+)"|([A-Za-z_]\w*))\s*:/gm)
  ) {
    const key = m[1] ?? m[2];
    if (key !== "hint" && key !== "scopes") keys.push(key);
  }
  for (const m of body.matchAll(/\[([^\]]*)\]/g)) keys.push(...strings(m[1]));
  return [...new Set(keys)];
}

/** The code lines of a block with their plan line and destination: every line of a ts/js block,
 * the added lines of a diff block (destination from its `+++ b/path` header when it has one). */
function codeLines(
  block: Block,
): { line: number; text: string; dest: string }[] {
  const all = block.lines.map((text, i) => ({
    line: block.start + i,
    text,
    dest: block.dest,
  }));
  if (kCodeLangs.includes(block.lang)) return all;
  if (block.lang !== "diff" && block.lang !== "patch") return [];
  let dest = block.dest;
  return all.flatMap((l) => {
    const header = /^\+\+\+ (?:b\/)?(\S+)/.exec(l.text);
    if (header) dest = header[1];
    return /^\+(?!\+\+)/.test(l.text)
      ? [{ ...l, text: l.text.slice(1), dest }]
      : [];
  });
}

/** `noRal`: path prefixes whose code cannot import src/deno_ral (kNoRalImportPaths), where a covered call is no error. */
export function checkDeno(
  plan: Plan,
  covered: readonly string[],
  noRal: readonly string[] = [],
): Finding[] {
  const findings: Finding[] = [];
  const counts: Record<string, number[]> = {};
  for (const { line, text, dest } of plan.blocks.flatMap(codeLines)) {
    const scope = scopeOf(dest);
    const where = dest === "" ? "destination unknown" : dest;
    const dotted = [...text.matchAll(/\bDeno\??\.(\w*)(?:\??\.(\w+))?/g)];
    if (dotted.length > 0) {
      (counts[scope] ??= []).push(...dotted.map(() => line));
    }
    for (const m of dotted) {
      const key = [m[1] + "." + m[2], m[1]].find((k) => covered.includes(k));
      const severity = scope === "src" || scope === "package/src"
        ? "blocking"
        : "warning";
      if (
        key && (severity === "blocking" || scope === "unknown") &&
        !noRal.some((p) => dest.startsWith(p))
      ) {
        findings.push({
          check: "deno",
          severity,
          line,
          message: `Deno.${key} is covered by src/deno_ral (${where})`,
        });
      }
    }
    if (
      kIndirectDenoRe.test(text) && scope !== "layer" && scope !== "other" &&
      !kCommentLineRe.test(text)
    ) {
      findings.push({
        check: "deno",
        severity: "warning",
        line,
        message: `indirect Deno reference (${where}): ${clip(text.trim(), 70)}`,
      });
    }
  }
  for (const [scope, at] of Object.entries(counts)) {
    findings.push({
      check: "deno",
      severity: "info",
      line: at[0],
      message:
        `${at.length} \`Deno.\` in code blocks for scope ${scope} (plan lines ${
          clip([...new Set(at)].join(", "), 60)
        }): ` +
        (scope === "layer" || scope === "other"
          ? "not counted by the ratchet"
          : "expected ratchet delta contribution, verify"),
    });
  }
  return findings;
}

export function checkPrComments(plan: Plan): Finding[] {
  const skipped = [
    "",
    "markdown",
    "md",
    "text",
    "txt",
    "json",
    "jsonc",
    ...kShellLangs,
  ];
  const named = "(\\bPRs? ?#?\\d|\\bTODO\\(PR)";
  const slash = new RegExp(`(//|/\\*|^\\s*\\*).*${named}`),
    hash = new RegExp(`(#|//).*${named}`);
  return plan.blocks.filter((b) => !skipped.includes(b.lang)).flatMap((block) =>
    block.lines.flatMap((text, i) =>
      (codeLines(block).length > 0 ? slash : hash).test(text)
        ? [{
          check: "pr-comments",
          severity: "warning" as Severity,
          line: block.start + i,
          message: `comment names a PR: ${clip(text.trim(), 90)}`,
        }]
        : []
    )
  );
}

// ---- 4. shell ------------------------------------------------------------------------------

function args(rest: string): string[] {
  return rest.split(/[|;&]|\s#/)[0].trim().split(/\s+/).filter((t) => t !== "");
}

/** The rule violations of one command line, run in the step titled `step`. */
export function shellIssues(
  line: string,
  step: string,
  isDir: (p: string) => boolean,
): string[] {
  const cmd = line.replace(/-m\s+("[^"]*"|'[^']*')/g, "-m"); // a commit message is not a command
  const issues: string[] = [];
  const dirLike = (t: string) =>
    t === "." || t.endsWith("/") || isDir(t.replace(/^["']|["']$/g, ""));
  if (/(^|[\s"'=(:<>])\/tmp(\/|\b)/.test(cmd)) {
    issues.push(
      "/tmp path (use a temp dir the plan creates, not a shared one)",
    );
  }
  const check = /\bdeno(\.exe)?["']? check\b(.*)/.exec(cmd);
  if (check && args(check[2]).length > 0 && !cmd.includes("--allow-import")) {
    issues.push("deno check without --allow-import");
  }
  const fmt = /\bdeno(\.exe)?["']? fmt\b(.*)/.exec(cmd);
  if (fmt && args(fmt[2]).every((t) => t.startsWith("-"))) {
    issues.push("deno fmt without explicit file arguments");
  }
  for (const m of cmd.matchAll(/\bgit add\b([^|;&]*)/g)) {
    const bad = args(m[1]).filter((t) =>
      ["-A", "--all", "-u"].includes(t) || (!t.startsWith("-") && dirLike(t))
    );
    if (bad.length > 0) {
      issues.push(`git add of a directory or of everything: ${bad.join(" ")}`);
    }
  }
  for (const m of cmd.matchAll(/\bgit checkout\b[^|;&]*?\s--\s([^|;&]*)/g)) {
    const bad = args(m[1]).filter(dirLike);
    if (bad.length > 0) {
      issues.push(`git checkout -- of a directory: ${bad.join(" ")}`);
    }
  }
  const reserved = /\bgit push\b|\bgh pr (create|ready)\b|\bgh workflow run\b/
    .exec(cmd);
  if (reserved && !/\(maintainer\)/i.test(step)) {
    issues.push(`${reserved[0]} outside a "(maintainer)" step`);
  }
  return issues;
}

export function checkShell(
  plan: Plan,
  isDir: (p: string) => boolean,
): Finding[] {
  const findings: Finding[] = [];
  // one finding per rule and block: a block that works under /tmp says so once, with the line count
  const run = (
    line: number,
    cmd: string,
    step: string,
    seen: Record<string, Finding>,
  ) => {
    for (const message of shellIssues(cmd, step, isDir)) {
      if (seen[message]) {
        seen[message].message = seen[message].message.replace(
          /( \(\+\d+ more in this block\))?$/,
          (_all, more) =>
            ` (+${more ? Number(/\d+/.exec(more)) + 1 : 1} more in this block)`,
        );
        continue;
      }
      seen[message] = {
        check: "shell",
        severity: "warning",
        line,
        message: `${message}: ${clip(norm(cmd), 80)}`,
      };
      findings.push(seen[message]);
    }
  };
  for (const block of plan.blocks.filter((b) => kShellLangs.includes(b.lang))) {
    const seen = {};
    let pending = "", first = 0;
    block.lines.forEach((text, i) => {
      if (pending === "") first = block.start + i;
      pending += text.replace(/\\$/, " ");
      if (text.endsWith("\\")) return;
      if (!/^\s*#/.test(pending)) run(first, pending, block.step, seen);
      pending = "";
    });
  }
  for (const { line, text, step } of plan.prose) {
    if (!/^\s*(Run:|[-*] \[[ xX]\] )/.test(text)) continue;
    const seen = {};
    for (const span of text.matchAll(kSpanRe)) {
      run(line, span[1], text + step, seen);
    }
  }
  return findings.sort((a, b) => a.line - b.line);
}

// ---- 5. release facts, 6. open decisions ---------------------------------------------------

export function quartoVersion(configuration: string): string {
  return /^export QUARTO_VERSION=(\d+\.\d+)/m.exec(configuration)?.[1] ?? "";
}

export function checkRelease(plan: Plan, current: string): Finding[] {
  const findings: Finding[] = [];
  const older = (v: string) => {
    const [a, b] = v.split(".").map(Number),
      [c, d] = current.split(".").map(Number);
    return a < c || (a === c && b < d);
  };
  const mentions: Record<string, number[]> = {};
  plan.lines.forEach((text, i) => {
    for (const m of text.matchAll(/\bchangelog-(\d+\.\d+)\.md\b/g)) {
      if (
        m[1] !== current &&
        !older(`${m[1].split(".")[0]}.${Number(m[1].split(".")[1]) + 1}`)
      ) {
        findings.push({
          check: "release",
          severity: "warning",
          line: i + 1,
          message: `${
            m[0]
          }: QUARTO_VERSION is ${current}, check the target release`,
        });
      }
    }
    for (const m of text.matchAll(/\bQuarto v?(\d+\.\d+)\b/g)) {
      (mentions[m[1]] ??= []).push(i + 1);
      if (older(m[1])) {
        findings.push({
          check: "release",
          severity: "warning",
          line: i + 1,
          message: `"${m[0]}" already shipped (QUARTO_VERSION is ${current}): ${
            clip(text.trim(), 70)
          }`,
        });
      }
    }
  });
  for (
    const [version, at] of Object.entries(mentions).filter(([v]) => !older(v))
  ) {
    findings.push({
      check: "release",
      severity: "info",
      line: at[0],
      message: `"Quarto ${version}" on plan lines ${
        clip(at.join(", "), 60)
      } (QUARTO_VERSION is ${current}; check against the release correction row)`,
    });
  }
  return findings;
}

/** "08" for "08-ral-process.md", "14b" for "14b-coverage-first.md". */
export function planId(file: string): string {
  return /^(\d+[a-z]?|HL)-/.exec(basename(file))?.[1] ?? "";
}

/** The four rg patterns at the head of OPEN-DECISIONS.md, in JS. `line` is the line in that file. */
export function decisionRows(
  decisions: string,
  id: string,
): { line: number; kind: string; row: string }[] {
  const p = `(\\bPRs? |\\bPRs? [0-9a-z, ]*(, | and ))${id}\\b`;
  const first = new RegExp(`^\\| [^|]*${p}`), anywhere = new RegExp(p);
  const rows: { line: number; kind: string; row: string }[] = [];
  decisions.split(/\r?\n/).forEach((row, i) => {
    const kind = first.test(row)
      ? "names the plan"
      : /^\| Any plan/.test(row)
      ? "any plan"
      : anywhere.test(row)
      ? "mentions the plan"
      : /^\| [^|]*(PRs [0-9a-z, ]*[0-9]–[0-9]|Phase [0-9])/.test(row)
      ? "range or phase: check whether it covers the plan"
      : "";
    if (kind !== "" && id !== "" && row.startsWith("|")) {
      rows.push({ line: i + 1, kind, row });
    }
  });
  return rows;
}

// ---- report --------------------------------------------------------------------------------

const kChecks: [string, string][] = [
  ["citations", "1. Citations"],
  ["deno", "2. Deno.* in code blocks"],
  ["pr-comments", "3. Comments naming a PR"],
  ["shell", "4. Shell commands"],
  ["release", "5. Release facts"],
  ["decisions", "6. OPEN-DECISIONS.md rows"],
];

export function summaryLine(
  name: string,
  findings: Finding[],
  stats: CitationStats,
): string {
  const n = (s: Severity) => findings.filter((f) => f.severity === s).length;
  const rows = findings.filter((f) => f.check === "decisions").length;
  return `plan-preflight ${name}: ${n("blocking")} blocking, ${
    n("warning")
  } warning, ${n("info") - rows} info; ` +
    `${stats.checked} citations (${stats.same} quotes same, ${stats.moved} moved, ${stats.notFound} not found); ${rows} open-decision rows`;
}

export function render(
  name: string,
  findings: Finding[],
  stats: CitationStats,
): string {
  const out: string[] = [];
  const mark = { blocking: "BLOCK", warning: "warn ", info: "info " };
  for (const [check, title] of kChecks) {
    const group = findings.filter((f) => f.check === check);
    out.push(`${title}${group.length === 0 ? ": nothing" : ""}`);
    for (const f of group) {
      out.push(
        `  ${mark[f.severity]} ${
          f.line > 0 ? "L" + f.line : "-"
        }  ${f.message}`,
      );
    }
  }
  out.push("", summaryLine(name, findings, stats));
  return out.join("\n");
}

/** Runs every check. `decisionsWidth` clips the printed OPEN-DECISIONS rows (0: whole rows). */
export function preflight(
  planFile: string,
  planText: string,
  repo: Repo,
  decisionsWidth = 0,
  elsewhere: Record<string, string> = {},
) {
  const plan = parsePlan(planText);
  const stats: CitationStats = { checked: 0, same: 0, moved: 0, notFound: 0 };
  const boundary = repo.read("tools/check-runtime-boundary.ts") ?? "";
  const covered = parseCoveredKeys(boundary);
  const noRal = [
    ...(/kNoRalImportPaths[^=]*=\s*\[([^\]]*)\]/.exec(boundary)?.[1] ?? "")
      .matchAll(/"([^"]+)"/g),
  ].map((m) => m[1]);
  const version = quartoVersion(repo.read("configuration") ?? "");
  const findings = [
    ...checkCitations(plan, repo, stats, elsewhere),
    ...checkDeno(plan, covered, noRal),
    ...checkPrComments(plan),
    ...checkShell(plan, (p) => repo.isDir(p)),
    ...checkRelease(plan, version),
  ];
  if (covered.length < 20) {
    findings.push({
      check: "deno",
      severity: "warning",
      line: 0,
      message:
        `only ${covered.length} keys read from kRalDenoReplacements: the covered-call check is unreliable`,
    });
  }
  const decisionsPath = "dev-docs/runtime-migration/OPEN-DECISIONS.md";
  for (
    const { line, kind, row } of decisionRows(
      repo.read(decisionsPath) ?? "",
      planId(planFile),
    )
  ) {
    const text = decisionsWidth > 0 ? clip(row, decisionsWidth) : row;
    findings.push({
      check: "decisions",
      severity: "info",
      line: 0,
      message: `OPEN-DECISIONS.md:${line} [${kind}] ${text}`,
    });
  }
  return {
    plan: basename(planFile),
    id: planId(planFile),
    quartoVersion: version,
    stats,
    findings,
  };
}

/** Paths on a "Create:" line of the other plans in `dir`, mapped to that plan's id. */
function createdByOtherPlans(
  dir: string,
  self: string,
): Record<string, string> {
  const created: Record<string, string> = {};
  for (
    const name of readdirSync(dir).filter((n) =>
      planId(n) !== "" && n.endsWith(".md") && n !== basename(self)
    ).sort().reverse()
  ) {
    for (
      const line of readFileSync(join(dir, name), "utf8").split("\n").filter((
        l,
      ) => /^\s*[-*] Create\b/.test(l))
    ) {
      pathsIn(line).forEach((p) => created[p] = planId(name));
    }
  }
  return created;
}

export function fsRepo(root: string): Repo {
  return {
    read: (path) => {
      try {
        return readFileSync(join(root, path), "utf8");
      } catch {
        return undefined;
      }
    },
    isDir: (path) =>
      !/[<>*$]/.test(path) && existsSync(join(root, path)) &&
      statSync(join(root, path)).isDirectory(),
  };
}

function main(argv: string[]): number {
  const flags = argv.filter((a) => a.startsWith("--"));
  const rootAt = argv.indexOf("--root");
  const files = argv.filter((a, i) =>
    !a.startsWith("--") && (rootAt < 0 || i !== rootAt + 1)
  );
  if (files.length !== 1) {
    console.error(
      "usage: plan-preflight.ts <plan.md> [--json] [--full-rows] [--root <dir>]",
    );
    return 2;
  }
  // tools/plan-preflight.ts -> repository root; a Windows file URL has "/C:/..." as its pathname
  const here = decodeURIComponent(new URL("..", import.meta.url).pathname)
    .replace(/^\/(?=[A-Za-z]:)/, "");
  const root = rootAt >= 0 ? argv[rootAt + 1] : here;
  let text: string;
  try {
    text = readFileSync(files[0], "utf8");
  } catch {
    console.error(`cannot read ${files[0]}`);
    return 2;
  }
  const width = flags.includes("--full-rows") || flags.includes("--json")
    ? 0
    : 220;
  const result = preflight(
    files[0],
    text,
    fsRepo(root),
    width,
    createdByOtherPlans(dirname(resolve(files[0])), files[0]),
  );
  const summary = summaryLine(result.plan, result.findings, result.stats);
  console.log(
    flags.includes("--json")
      ? JSON.stringify({ ...result, summary }, null, 2)
      : render(result.plan, result.findings, result.stats),
  );
  return result.findings.some((f) => f.severity === "blocking") ? 1 : 0;
}

// `import.meta.main` exists on Deno and on Node >= 22.18; the argv comparison covers older Node.
const isMain = (import.meta as { main?: boolean }).main ??
  (process.argv[1] !== undefined &&
    import.meta.url.endsWith(resolve(process.argv[1]).replace(/\\/g, "/")));
if (isMain) {
  // exitCode, not exit(): on Node, exit() can cut off piped stdout before it drains.
  process.exitCode = main(process.argv.slice(2));
}
