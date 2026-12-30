# quarto-cli to q2 map

Use this map to choose the q2 code and empirical check for an unresolved area. The report's `q2_ref` is the build commit of the nightly under test; inspect q2 at that ref when checking reachability. Runtime routing and `resources/vendored.toml` at that ref are authoritative when this orientation map and current code differ.

## 1. Format routing

q2 divides rendering between native Rust and a Pandoc-hybrid pipeline.

| Quarto format family | q2 path | Impact of a Quarto 1 filter or render change |
|---|---|---|
| HTML, Revealjs, Dashboard | Native Rust transforms and resolvers; the main vendored Lua pipeline is not used. | Look for a Rust counterpart and test native output. A vendored Lua fix alone does not establish native coverage. |
| PDF, LaTeX, Beamer, ConTeXt | Pandoc-hybrid TeX targets. Rust handles dispatch and, where applicable, compilation. | Check the vendored filters and templates for source changes. For compilation changes, inspect the Rust implementation and compare the build behavior. |
| docx, pptx, epub, Typst, gfm/commonmark/markdown, odt, rtf, rst, org, and Pandoc slide formats | Rust prefix stages, then Pandoc with the vendored Quarto 1 `main.lua`. | Check the asset pin and the vendored source, then test the relevant hybrid output. |

Useful q2 entry points are `crates/quarto-core/src/format.rs` (`FormatIdentifier::is_native()` and `is_pandoc_hybrid()`), the render command's format gate, and the pipeline construction in `crates/quarto-core/src/pipeline.rs`. Native callout and crossref behavior lives in transforms such as `callout_resolve.rs` and `crossref_render.rs`.

In the hybrid pipeline, custom nodes cross as a wire format and `quarto2-shim.lua` rebuilds Quarto 1 nodes. User Lua filters run in q2's own Lua environment, without Quarto 1's `quarto.Callout` API. The vendored built-in filters and user filters therefore need different reachability checks. See q2's `claude-notes/designs/pandoc-hybrid-architecture.md` for the current architecture.

## 2. Vendored assets and paths

`resources/vendored.toml` has a separate pin for each Quarto 1 asset. Its `upstream.paths` is the authoritative source-path list used by `classify`; keep runtime coverage checks tied to that file rather than treating this table as a second registry.

| quarto-cli source area | q2 counterpart |
|---|---|
| `src/resources/filters/**` | `resources/pandoc-filters/filters/**` for hybrid formats, plus any native Rust transform for HTML/Revealjs/Dashboard. |
| `src/resources/pandoc/datadir/**` | `resources/pandoc-filters/pandoc/datadir/**` |
| `src/resources/formats/typst/pandoc/quarto/**` | `resources/pandoc-filters/typst-template/**` |
| `src/resources/formats/{pdf,beamer}/pandoc/**` | `resources/pandoc-filters/latex-template/` and `beamer-template/`, respectively. The registry excludes the reference copies `latex.template`, `beamer.template` and `latex.common`. |
| `src/resources/language/**` | `resources/language/**` |
| HTML, Bootstrap, and Dashboard SCSS covered by an asset | `resources/scss/**` |
| `src/resources/extensions/quarto/**` | `resources/extensions/quarto/**` |
| Typst packages | `resources/typst-packages/**` |
| docx, epub, and HTML format includes covered by an asset | `resources/formats/**` |
| Search JavaScript asset | q2's search asset and path in `resources/vendored.toml` |
| knitr R scripts asset | q2's knitr asset and path in `resources/vendored.toml` |

Two assets may have no `upstream.paths`; they claim no quarto-cli source path and must not be used to establish coverage. A path-segment prefix matters: coverage of `src/resources/filters` does not cover a sibling such as `src/resources/filtersx`.

Asset ancestry is provenance, not proof that a change shipped. If the asset ref contains the PR merge commit, the area remains `needs-check`: inspect the registry note under the contained-pin rule in [verdicts.md](verdicts.md), and test native formats in Rust where applicable. If the ref does not contain the merge commit, the vendored part is `pending-revendor`; an all-formats filter change still needs a separate native Rust check. Re-vendoring is owned by q2's asset update procedure, not by a gap issue for the pin alone.

For update work, read the target asset's README, including its local patches and update procedure. Code-side `QUARTO_CLI_PIN` and `PANDOC_PIN` values in `crates/quarto-core/src/pandoc_filters/mod.rs` also participate in pin agreement. Use q2's vendored lint and outdated checks rather than duplicating their rules here.

## 3. Rust counterparts and lookup

| quarto-cli area | Where to look in q2 |
|---|---|
| `src/command/render/latexmk/**` | TeX dispatch in `crates/quarto-core/src/tex_dispatch.rs` and compilation in `crates/quarto-core/src/stage/stages/tex_compile/`. |
| `src/command/render/**`, `src/format/**` | Rust render and format implementations; there is no vendored TypeScript copy. |
| `src/core/**`, `src/project/**` | Corresponding Rust core and project behavior; establish the counterpart by symbol and behavior. |
| Filter parameters and crossref/Typst parameters | `crates/quarto-core/src/pandoc_filters/params.rs`, `crossref_params.rs`, and `typst_params.rs` |
| Revealjs behavior | `crates/quarto-core/src/revealjs/**` and related native transforms |
| `src/resources/schema/**` | No vendored schema counterpart was found in the research. Treat this as unresolved and verify current q2 validation rather than assuming parity or absence. |

Rust comments often name the original Lua or TypeScript source. From a q2 checkout, start with the changed file's basename and the vendored registry:

```bash
rg -n '<basename>' crates/ resources/vendored.toml
```

For a filter change, search both the basename and the transform or node it implements. A matching vendored Lua line establishes presence only in the hybrid asset; it does not prove that native HTML/Revealjs/Dashboard reaches equivalent code. Conversely, a native transform does not prove hybrid parity.

q2 keeps a reference quarto-cli checkout under `external-sources/quarto-cli` for source diffs when available. Confirm its ref before using it as evidence.

## 4. q2 documentation and skills

Read q2's own `AGENTS.md` for its External Sources Policy and vendored registry rules, transform pipeline phases, end-to-end verification, custom lint checks, and terminology. Its current instructions take precedence over this summary.

Use q2's own skills for their specialized procedures instead of copying them into this skill:

- `upgrade-vendored-deps` for asset updates and drift checks;
- `study-external-repo` for investigating an upstream source repository;
- `preview-render-parity` for render parity work;
- `triage` for q2 issue triage;
- `nightly-issue-sweep` for understanding how open q2 issues may be picked up for automated work.

Follow each skill from the q2 checkout at the relevant ref. The quarto-cli impact check produces a verdict and, for a confirmed gap, an issue draft; it does not perform the port or asset update itself.
