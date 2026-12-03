All changes included in 1.12:

## Regression fixes

- ([#15394](https://github.com/quarto-dev/quarto-cli/issues/15394)): Fix Word callouts ending with an extra empty line when their content ends with text, a list or a code block (regression introduced in v1.8.1), and `simple` and `minimal` callouts ending with a table making Word refuse to open the document and LibreOffice show their content outside the callout box. (reported by @JoKeyser)
- ([#15486](https://github.com/quarto-dev/quarto-cli/issues/15486)): Fix Quarto installing and starting on macOS older than 14 (Sonoma), where HTML renders and `quarto check` then failed with `Theme file compilation failed` (regression introduced in v1.10.18, whose bundled Dart Sass needs macOS 14). The macOS installer now refuses to install on older macOS, and `quarto` stops with an error explaining the requirement, which `QUARTO_SKIP_MACOS_VERSION_CHECK=1` bypasses. With `QUARTO_DART_SASS` pointing to an existing Sass, which replaces the bundled one, `quarto` requires macOS 12 instead, but the installer still requires macOS 14, so use the macOS tarball on macOS 12 and 13.
- ([#15551](https://github.com/quarto-dev/quarto-cli/pull/15551)): Fix the `quarto preview` service for Python Shiny documents not listening on the port it reports, so IDE re-render and stop requests for those documents failed (regression introduced in v1.8.3). See [PSA-2026-0021](https://docs.posit.co/announcements/posts/PSA-2026-0021.html).

## Dependencies

- ([#15275](https://github.com/quarto-dev/quarto-cli/pull/15275)): Update dependencies:
  - Update `dart-sass` to 1.107.1.
  - Update `esbuild` to 0.28.2 (fixes a CSS minification bug involving `&` and a TypeScript import-alias tree-shaking bug).
  - Update `typst-gather` to 0.2.4.
  - Update `verapdf` to 1.30.3 (used by `quarto install verapdf` for PDF/A validation).
- ([#15320](https://github.com/quarto-dev/quarto-cli/pull/15320)): Update `pandoc` to 3.13. Pandoc changes that alter existing documents:
  - A duplicated key in a YAML bibliography file, such as two `title` fields in one reference, or in a YAML metadata block after the front matter, now stops the render with an error. Before, the last value was kept.
  - In Word output, cross-reference targets are hidden bookmarks with generated names. Links inside the document still work, but a link from outside it to a Quarto id, such as `report.docx#fig-plot`, no longer finds the target.
  - In Word output, an image width given as a percentage is now a percentage of the text width, so small images can get larger.
  - In PowerPoint output, a slide with text followed by a table now uses the "Title and Content" layout instead of "Content with Caption", and a slide with bullets, a table and more bullets is no longer split in two.
  - HTML without the Bootstrap theme (`minimal: true`, `theme: none`, `theme: pandoc`) and Pandoc's other HTML formats now render math as MathML when no `html-math-method` is set, instead of plain text. Set `html-math-method: plain` for the previous output.
  - The `--katex`, `--mathjax`, `--mathml` and `--webtex` options of `quarto render` still work but now print a deprecation warning pointing to `--math-method`.
  - In citeproc bibliographies, a lowercase particle written in a `family` name, such as `de Gaulle`, now stays part of it, so the entry sorts under "d". Use the `non-dropping-particle` field to keep the previous sorting.
  - YAML metadata blocks after the front matter are now read as YAML 1.2, so `yes` and `no` there are strings, as they already were in the front matter.
  - In Typst output, a Div with a `typst-label` attribute now gets that Typst label, and a Span with `lang` sets the text language.
  - A nested ordered list must now start at 1. An item `1. one` followed by an indented `3. sub3` no longer starts a sublist: `3. sub3` is plain text in the parent item.
  - ([#14987](https://github.com/quarto-dev/quarto-cli/issues/14987)): Fix Typst compilation failing on math such as `$[x]^T \in A$`, where the space after an escaped expression was dropped (`unknown variable: Tin`).

## Accessibility

- ([#14755](https://github.com/quarto-dev/quarto-cli/issues/14755)): Remove the orphan `listitem` role from citations placed in the margin and from the appendix "cite as" entry. (author: @mcanouil)
- ([#14838](https://github.com/quarto-dev/quarto-cli/issues/14838)): Fix the floating color scheme toggle being the last stop in keyboard and screen reader order on pages without a navbar; it now comes before the main content. (author: @mcanouil)
- ([#14969](https://github.com/quarto-dev/quarto-cli/issues/14969)): Fix the collapsed table of contents and sidebar menus, shown in reader mode or when wide content overlaps them: their toggles can now be opened with the keyboard and tell screen readers whether they are expanded, and links hidden behind or inside a closed menu no longer take focus.
- ([#15170](https://github.com/quarto-dev/quarto-cli/issues/15170)): Fix the lightbox link of an off-theme `.light-content` or `.dark-content` image staying in the tab order and opening the hidden image. The link is now hidden together with its image. (author: @mcanouil)
- ([#15173](https://github.com/quarto-dev/quarto-cli/issues/15173)): Fix inline links in the cells of table listings having no underline, so they are no longer marked by color alone. Links that fill a whole cell stay plain. (author: @mcanouil)
- ([#15174](https://github.com/quarto-dev/quarto-cli/issues/15174)): Fix code blocks with the `.visually-hidden` class being reported by axe as a scrollable region without keyboard access. (author: @mcanouil)
- ([#15187](https://github.com/quarto-dev/quarto-cli/issues/15187)): Fix keyboard access to the "Back to top" button (`back-to-top-navigation`): it now appears when focused and returns focus to the top of the page when activated. (author: @mcanouil)
- ([#15166](https://github.com/quarto-dev/quarto-cli/issues/15166)): Fix the author email link in the HTML title block having no accessible name. A custom `_title-meta-author.html` partial set with `template-partials` that copied the icon-only email link needs the same change: an `aria-label` on the link and `aria-hidden="true"` on its icon. (author: @mcanouil)
- ([#15188](https://github.com/quarto-dev/quarto-cli/issues/15188)): Fix navbar menu toggles being announced as links by screen readers. (author: @mcanouil)
- ([#15190](https://github.com/quarto-dev/quarto-cli/issues/15190)): Fix the sidebar link to the current page not being exposed to screen readers. (author: @mcanouil)
- ([#14679](https://github.com/quarto-dev/quarto-cli/issues/14679)): Fix footnote back-links and other links in the appendix failing WCAG contrast, because the appendix was dimmed with `opacity`. The appendix text is now dimmed with a color, and links keep their own color. (author: @mcanouil)
- ([#15167](https://github.com/quarto-dev/quarto-cli/issues/15167)): Fix the categories of the title block failing WCAG contrast. The text now keeps its full color and only the border is softened. (author: @mcanouil)
- ([#15169](https://github.com/quarto-dev/quarto-cli/issues/15169)): Fix links inside `h3` to `h6` headings failing WCAG contrast, because the headings were dimmed with `opacity`. (author: @mcanouil)
- ([#15269](https://github.com/quarto-dev/quarto-cli/pull/15269)): Announce every link that opens a new tab to screen readers, not only links opened by `link-external-newwindow`. (author: @mcanouil)
- ([#15306](https://github.com/quarto-dev/quarto-cli/issues/15306)): Fix the notebook preview title taking the theme's heading color on the primary-colored header bar, which left it low-contrast or unreadable with themes such as `lux` or a custom `$headings-color`. The title now uses the same color as the header buttons. (author: @SabyaXSachi)
- ([#15401](https://github.com/quarto-dev/quarto-cli/issues/15401)): Fix overlapping links in the TOC sidebar's "Other Formats", "Other Links" and "Code Links" lists and repository actions ("Edit this page", ...), which failed WCAG 2.5.8 (Target Size). (author: @chanellebingham)
- ([#15428](https://github.com/quarto-dev/quarto-cli/issues/15428)): Fix the Reveal.js chalkboard buttons not being reachable or operable with the keyboard, nor announced as buttons by screen readers. (author: @seragAhmed)
- ([#15438](https://github.com/quarto-dev/quarto-cli/issues/15438)): Fix the table of contents marking the entry for the section in view for sighted readers only, so screen readers can now tell which entry is current. (author: @chanellebingham)
- ([#15440](https://github.com/quarto-dev/quarto-cli/issues/15440)): Announce navbar and sidebar links that open a new tab to screen readers, like other links. They still get no external link icon.
- ([#15447](https://github.com/quarto-dev/quarto-cli/issues/15447)): Fix the dashboard card expand button drawing its icon in black, which made it nearly invisible in dark mode. The icon now uses the button's text color.
- ([#15517](https://github.com/quarto-dev/quarto-cli/issues/15517)): Fix the collapsed "On this page" menu, shown in reader mode or when wide content overlaps the table of contents, which kept marking the section that was in view when the menu appeared and left the current section's subsections collapsed.
- ([#14679](https://github.com/quarto-dev/quarto-cli/issues/14679)): Fix footnote back-links and other links in the appendix failing WCAG contrast, because the appendix was dimmed with `opacity`. The appendix text is now dimmed with a color, and links keep their own color. (author: @mcanouil)
- ([#15167](https://github.com/quarto-dev/quarto-cli/issues/15167)): Fix the categories of the title block failing WCAG contrast. The text now keeps its full color and only the border is softened. (author: @mcanouil)
- ([#15169](https://github.com/quarto-dev/quarto-cli/issues/15169)): Fix links inside `h3` to `h6` headings failing WCAG contrast, because the headings were dimmed with `opacity`. (author: @mcanouil)

## Formats

### All Formats

- ([#12649](https://github.com/quarto-dev/quarto-cli/issues/12649)): Fix name particles such as `de` or `van` missing from author names in title blocks and JATS output.
- ([#15344](https://github.com/quarto-dev/quarto-cli/pull/15344)): A Div with an id that starts with a heading now renders as that heading's section, which takes the Div's classes, so CSS such as `div.myclass > section` no longer matches. Quarto keeps the heading id on the section, so crossrefs and table of contents links still target the heading; in beamer, DocBook, ConTeXt, AsciiDoc and revealjs the Div's id is no longer written.
- ([#15371](https://github.com/quarto-dev/quarto-cli/issues/15371)): Fix authors written with only a given name being dropped from the title block and JATS output, or getting the given name repeated as the family name in JATS.
- ([#15378](https://github.com/quarto-dev/quarto-cli/issues/15378)): Fix `cap-location: margin` failing to compile in beamer and being ignored in revealjs and dashboards. Formats without a margin column now place the caption at the bottom and print a warning.

### `html`

- ([#9606](https://github.com/quarto-dev/quarto-cli/issues/9606)): Fix `format-links` entries written as `{format, text}` adding a second, default link for the same format instead of renaming its link.
- ([#13390](https://github.com/quarto-dev/quarto-cli/issues/13390)): Fix code blocks inside list items and table cells showing a second background colour around the code. (author: @mcanouil)
- ([#15058](https://github.com/quarto-dev/quarto-cli/issues/15058)): Fix code blocks inside callouts having no left padding: they now get the same left padding as code blocks outside callouts. (author: @mcanouil)
- ([#15059](https://github.com/quarto-dev/quarto-cli/issues/15059)): Fix the code annotation gutter keeping a grey background when `code-block-bg` is `false`. (author: @mcanouil)
- ([#15179](https://github.com/quarto-dev/quarto-cli/issues/15179)): Fix the color scheme toggle icon drawing larger than the other tools in the docked sidebar tools row. The color scheme and reader mode toggle icons now follow the font size of their container. (author: @mcanouil)
- ([#15269](https://github.com/quarto-dev/quarto-cli/pull/15269)): Fix `link-external-newwindow` overriding a `target` set explicitly on a link. (author: @mcanouil)
- ([#15296](https://github.com/quarto-dev/quarto-cli/issues/15296)): Fix pages failing to work when the browser blocks site storage: the announcement now shows, and colour scheme, tabset and reader mode choices last for the page view. (author: @mcanouil)
- ([#15297](https://github.com/quarto-dev/quarto-cli/issues/15297)): Fix the table of contents highlight not following the scroll position when a heading id contains a `%` or a `:`. (author: @chenyangsu)
- ([#15320](https://github.com/quarto-dev/quarto-cli/pull/15320)): Update `theme: pandoc` to Pandoc 3.13's styles:
  - Links inherit the text color unless `linkcolor` is set, and horizontal rules and table borders follow the text color.
  - Printed output drops backgrounds and uses the 11pt print size of the other Quarto HTML themes.
  - Pandoc 3.13's automatic dark mode is not enabled.
- ([#15373](https://github.com/quarto-dev/quarto-cli/pull/15373)): Fix name particles such as `de` or `van` missing from editor names in the `citation_editor` Google Scholar meta tags, and `undefined` shown for an editor without a given name.
- ([#15430](https://github.com/quarto-dev/quarto-cli/issues/15430)): Fix `template-partials` with `title-metadata.html` failing to render when the title block is turned off with `title-block-style: none`.

### `pdf`

- ([#15082](https://github.com/quarto-dev/quarto-cli/issues/15082)): Fix automatic installation of missing hyphenation patterns when babel loads a PDF document’s language from a locale file.
- ([#15251](https://github.com/quarto-dev/quarto-cli/pull/15251)): Fix algorithm blocks (`#alg-`) being set in italics. Their body is now upright, like definitions, examples and exercises. (author: @mcanouil)
- ([#15320](https://github.com/quarto-dev/quarto-cli/pull/15320)): Update to Pandoc's LaTeX template following Pandoc 3.13 support:
  - Table captions are set with the `caption` package, with a 6pt gap to the table.
  - Footnotes in long tables are placed after the table by Pandoc, and no longer rely on `footnotehyper`.
- ([#15376](https://github.com/quarto-dev/quarto-cli/issues/15376)): Fix a missing BibTeX style file (`.bst`) not being installed automatically with `cite-method: natbib`, and the render crashing on Windows instead of reporting the error.
- ([#15380](https://github.com/quarto-dev/quarto-cli/pull/15380)): Fix BibTeX running for `cite-method: natbib` documents without citations, which failed the render when the bibliography style is not installed.

### `revealjs`

- ([#7378](https://github.com/quarto-dev/quarto-cli/issues/7378)): Add `code-line-fragment-indices` to set the fragment index of each step of stepped `code-line-numbers` highlighting. (author: @mcanouil)
- ([#8938](https://github.com/quarto-dev/quarto-cli/issues/8938)): Fix figure captions placed below the image when `fig-cap-location: top` is set and the image is auto-stretched to fill the slide.
- ([#15451](https://github.com/quarto-dev/quarto-cli/issues/15451)): Fix document options not reaching a Reveal.js plugin whose `config` key is already in kebab case, such as `revealjs-myplugin`.

### `typst`

- ([#15168](https://github.com/quarto-dev/quarto-cli/issues/15168)): Fix definitions, examples and exercises being set in italics in Typst output with the default `theorem-appearance: simple`. Their body is now upright, as in LaTeX output, while theorems, lemmas, corollaries, propositions and conjectures keep an italic body. (author: @mcanouil)
- ([#15251](https://github.com/quarto-dev/quarto-cli/pull/15251)): Fix algorithm blocks (`#alg-`) being set in italics with `theorem-appearance: simple` and using the colours of theorems with `theorem-appearance: fancy`. They now look like definitions, examples and exercises. (author: @mcanouil)
- ([#15320](https://github.com/quarto-dev/quarto-cli/pull/15320)): Update to Pandoc's Typst template following Pandoc 3.13 support:
  - Horizontal rules are full-width, using Typst 0.15's native `divider`. A Typst binary set with `QUARTO_TYPST` must be 0.15 or later.
  - In a tight definition list, a one-paragraph definition now sits on the same line as its term.
  - Bibliographies apply the hanging indent and entry spacing of the CSL style, which were dropped before.
- ([#15414](https://github.com/quarto-dev/quarto-cli/issues/15414)): Add the callout `kind` and `appearance` as named arguments to the Typst `callout()` function. Templates and extensions that redefine `callout()` must accept them, for example with `..args`. (author: @mcanouil)
- ([#15481](https://github.com/quarto-dev/quarto-cli/pull/15481)): Fix Typst compilation failing for cross-referenced callouts when a callout title or prefix set under `language:` contains a double quote.
- ([#15481](https://github.com/quarto-dev/quarto-cli/pull/15481)): Fix untitled callouts without a cross-reference showing their type's name as a title when their appearance is not `default`, such as "None" for a plain `.callout`. As in other formats, they now have no title bar. Templates and extensions that redefine `callout()` receive `title: none` for these callouts.

## Projects

### `website`

- ([#15269](https://github.com/quarto-dev/quarto-cli/pull/15269)): Fix listing `image-alt` values containing quotes or `&` rendering broken or double-escaped alt text. (author: @mcanouil)
- ([#15269](https://github.com/quarto-dev/quarto-cli/pull/15269)): Add `target` and `rel` options to listings and listing items, with the listing value as the default for its items. (author: @mcanouil)
- ([#15366](https://github.com/quarto-dev/quarto-cli/pull/15366)): Fix name particles such as `de` or `van` missing from author names in listings and their RSS feeds, and `undefined` shown for a structured author name without a given name.
- ([#15421](https://github.com/quarto-dev/quarto-cli/issues/15421)): Fix misaligned headings in grid columns on narrow screens in websites.
- ([#15446](https://github.com/quarto-dev/quarto-cli/issues/15446)): Fix fonts and other files under `_extensions/` failing to load on Windows when a `url()` in an `include-in-header` style block references them, because the rewritten path used backslashes.

## Lua API

- ([#15481](https://github.com/quarto-dev/quarto-cli/pull/15481)): Fix render failure when a Lua filter creates a callout with `quarto.Callout()` without a `type`. Such a callout now renders like a markdown `.callout`.

## Commands

### `quarto install`

- ([#15388](https://github.com/quarto-dev/quarto-cli/pull/15388)): Fix `quarto install tinytex` and `quarto update tinytex` failing with `403 - Forbidden` when many machines share an IP address, such as CI runners or corporate networks. The latest release is now found without the GitHub API unless a `GH_TOKEN` or `GITHUB_TOKEN` is set.

### `quarto preview`

- ([#14783](https://github.com/quarto-dev/quarto-cli/issues/14783)): Fix `quarto preview` ignoring project metadata contributed by an extension, such as `brand`. Contributed project metadata now applies to every command that builds a project context, `quarto inspect` included. (author: @mcanouil)
- ([#15266](https://github.com/quarto-dev/quarto-cli/issues/15266)): Fix `quarto preview` keeping the project metadata an extension contributed at startup, such as `brand`, after its `_extension.yml` changes.
- ([#15550](https://github.com/quarto-dev/quarto-cli/issues/15550)): Fix `quarto preview` returning an error for a folder whose name contains `%`, a space or a non-ASCII character when it is opened without a trailing slash. The redirect that adds the trailing slash now percent-encodes the folder name.
- ([#15551](https://github.com/quarto-dev/quarto-cli/pull/15551)): Fix security issues in the `quarto preview` server. See [PSA-2026-0011](https://docs.posit.co/announcements/posts/PSA-2026-0011.html).
- ([#15551](https://github.com/quarto-dev/quarto-cli/pull/15551)): Remove the legacy re-render requests sent by RStudio 2022.07 and earlier. Re-render on save no longer works in those versions; preview and stop still do. See [PSA-2026-0011](https://docs.posit.co/announcements/posts/PSA-2026-0011.html).

### `quarto render`

- ([#15321](https://github.com/quarto-dev/quarto-cli/pull/15321)): Support Pandoc's `--math-method` option, so `--math-method=katex` works with `--embed-resources` and in `llms.md` output, as `--katex` does.
- ([#15358](https://github.com/quarto-dev/quarto-cli/pull/15358)): Fix equation numbers missing from HTML output when the math method is chosen with `--mathml` or `--math-method`.

### `quarto run`

- ([#15490](https://github.com/quarto-dev/quarto-cli/pull/15490)): `quarto run`, project `pre-render`/`post-render` scripts and `ipynb-filters` now print a one-time warning when they run a TypeScript or JavaScript script on Deno: starting with Quarto 1.13 these scripts run on Node by default, and scripts that use the `Deno` API or `stdlib/*` imports may need changes (see <https://quarto.org/docs/projects/scripts-deno-to-node.html>). Quarto's own bundled scripts never show it. Set `QUARTO_RUN_DENO_NOTICE=0` to hide the warning.

### `quarto use`

- ([#14907](https://github.com/quarto-dev/quarto-cli/issues/14907)): Fix the `vscode.svg` image shipped with `quarto use binder` making macOS Finder, Spotlight and QuickLook thumbnailing consume hundreds of gigabytes of memory.

## Extensions

- ([#15063](https://github.com/quarto-dev/quarto-cli/issues/15063)): Fix a format extension's own `language` file stopping the render with a "does not exist" error, and its `metadata-files` being ignored. Both now resolve relative to the extension's directory, and per-language files such as `_language-fr.yml` load beside the `language` file. (author: @mcanouil)
- ([#15435](https://github.com/quarto-dev/quarto-cli/pull/15435)): `quarto.system.execProcess` (the engine-extension API) ignores the Deno-specific options `uid`, `gid` and `windowsRawArguments`, which were never part of the API declared in `@quarto/types`.

## Other fixes and improvements

- ([#13498](https://github.com/quarto-dev/quarto-cli/issues/13498)): Add `categories` to the document schema, so it is completed, validated and listed in the HTML reference.
- ([#14389](https://github.com/quarto-dev/quarto-cli/pull/14389)): Add `ar` (Arabic) language translation. The `skip-to-content`, `navigation-*-label`, `scrollable-*-label`, `link-external-newwindow-label`, `announcement-dismiss-label` and `revealjs-menu-button-label` keys use reviewed machine translation. (author: @ezAldinWaez)
- ([#14822](https://github.com/quarto-dev/quarto-cli/issues/14822)): Translate the `tools-share`, `tools-download`, and `skip-to-content` language keys in Greek. (author: @sogav21)
- ([#14822](https://github.com/quarto-dev/quarto-cli/issues/14822)): The Lithuanian search label and the Swedish caution callout title no longer fall back to English.
- ([#14822](https://github.com/quarto-dev/quarto-cli/issues/14822)): Translate the `title-block-modified` language key in Korean, and the `code-links-title`, `launch-binder-title`, `launch-dev-container-title`, `listing-page-field-wordcount` and `listing-page-words` language keys in Serbian (Latin), using reviewed machine translation.
- ([#15126](https://github.com/quarto-dev/quarto-cli/issues/15126)): Translate the `revealjs-menu-button-label` language key in Brazilian Portuguese (author: @bonijoao), and, using reviewed machine translation, in Azerbaijani, Basque, Bulgarian, Catalan, Chinese, Czech, Finnish, German, Hebrew, Icelandic, Indonesian, Italian, Japanese, Korean, Lithuanian, Norwegian Bokmål, Norwegian Nynorsk, Polish, Portuguese, Russian, Serbian (Latin), Slovak, Slovenian, Spanish, Swedish, Turkish and Ukrainian.
- ([#15225](https://github.com/quarto-dev/quarto-cli/pull/15225)): Fix several Brazilian Portuguese (`pt-BR`) translations, including the table of contents title (now "Sumário") and the proof title (now "Demonstração"), and translate the `link-external-newwindow-label` language key. (author: @bonijoao)
- ([#15260](https://github.com/quarto-dev/quarto-cli/issues/15260)): Translate the `link-external-newwindow-label` language key, the new-tab announcement for external links, in Basque, Catalan, Chinese (Simplified and Traditional), Czech, Danish, Dutch, Finnish, French, Hebrew, Icelandic, Indonesian, Italian, Japanese, Korean, Lithuanian, Norwegian Bokmål, Norwegian Nynorsk, Polish, Portuguese, Russian, Serbian (Latin), Slovak, Slovenian, Spanish, Swedish, Turkish and Ukrainian, using reviewed machine translation.
- ([#15268](https://github.com/quarto-dev/quarto-cli/issues/15268)): Translate the `skip-to-content` language key in Bulgarian, Catalan, Czech, Danish, Finnish, Hebrew, Indonesian, Korean, Lithuanian, Norwegian Bokmål, Norwegian Nynorsk, Polish, Russian, Serbian (Latin), Slovak, Slovenian, Swedish, Turkish and Ukrainian, using reviewed machine translation.
- ([#15271](https://github.com/quarto-dev/quarto-cli/issues/15271)): Translate the `tools-share` and `tools-download` language keys in Catalan, Chinese, Czech, Danish, Dutch, Finnish, French, German, Hebrew, Indonesian, Italian, Japanese, Korean, Lithuanian, Norwegian Bokmål, Norwegian Nynorsk, Polish, Portuguese, Russian, Slovak, Swedish, Turkish and Ukrainian, and `tools-share` in Serbian (Latin), using reviewed machine translation.
- ([#15289](https://github.com/quarto-dev/quarto-cli/issues/15289)): Translate the `announcement-dismiss-label` language key, the accessible name of the close button of a website announcement, in Azerbaijani, Basque, Bulgarian, Catalan, Chinese (Simplified and Traditional), Czech, Dutch, Finnish, French, German, Hebrew, Icelandic, Indonesian, Italian, Japanese, Korean, Lithuanian, Norwegian Nynorsk, Polish, Portuguese, Russian, Serbian (Latin), Slovak, Slovenian, Spanish, Swedish, Turkish and Ukrainian, using reviewed machine translation.
- ([#15325](https://github.com/quarto-dev/quarto-cli/issues/15325)): Validate and offer completion for `column`, `fig-column` and `tbl-column` in document front matter for HTML, PDF/LaTeX and Typst, the formats that lay them out. They already took effect there, but an invalid value was silently accepted.
- ([#15341](https://github.com/quarto-dev/quarto-cli/issues/15341)): Fix non-ASCII characters in large output from external tools such as Pandoc, knitr or LaTeX occasionally turning into `�`.
- ([#15427](https://github.com/quarto-dev/quarto-cli/pull/15427)): Sort directory entries by name in a locale-independent order when listing themes in `quarto capabilities`, choosing a brand extension with `quarto use brand`, loading bslib component SCSS files, writing MECA manifest entries for files in supporting directories, and discovering extensions, where the new order can change which extension Quarto uses for a duplicate ID or which value it uses for a conflicting project option such as `execute-dir`.
