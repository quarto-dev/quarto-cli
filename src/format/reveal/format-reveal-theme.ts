/*
 * format-reveal-theme.ts
 *
 * Copyright (C) 2021-2022 Posit Software, PBC
 */

import { dirname, join, relative } from "../../deno_ral/path.ts";
import {
  existsSync,
  readFileSync,
  readTextFileSync,
} from "../../deno_ral/fs.ts";
import { cwd } from "../../deno_ral/process.ts";

import { kTheme } from "../../config/constants.ts";
import {
  Format,
  kTextHighlightingMode,
  Metadata,
  SassBundleLayers,
  SassBundleLayersWithBrand,
  SassLayer,
} from "../../config/types.ts";

import { isFileRef } from "../../core/http.ts";
import { pathWithForwardSlashes } from "../../core/path.ts";
import { formatResourcePath, resourcePath } from "../../core/resources.ts";
import {
  cleanSourceMappingUrl,
  compileSass,
  mergeLayers,
  outputVariable,
  sassLayerFile,
  SassVariable,
  sassVariable,
} from "../../core/sass.ts";

import {
  kCodeBlockHeight,
  kRevealColorScheme,
  kRevealJsUrl,
} from "./constants.ts";
import { resolveTextHighlightingLayer } from "../html/format-html-scss.ts";
import { revealDarkMode } from "../html/format-html-info.ts";
import { quartoBaseLayer } from "../html/format-html-shared.ts";
import { TempContext } from "../../core/temp.ts";
import { hasAdaptiveTheme } from "../../quarto-core/text-highlighting.ts";
import { copyMinimal, copyTo } from "../../core/copy.ts";
import { titleSlideScss } from "./format-reveal-title.ts";
import { asCssFont, asCssNumber } from "../../core/css.ts";
import { cssHasDarkModeSentinel } from "../../core/pandoc/css.ts";
import { pandocNativeStr } from "../../core/pandoc/codegen.ts";
import { ProjectContext } from "../../project/types.ts";
import { brandRevealSassLayers } from "../../core/sass/brand.ts";
import { md5HashBytes } from "../../core/hash.ts";

export const kRevealLightThemes = [
  "white",
  "beige",
  "sky",
  "serif",
  "simple",
  "solarized",
];

export const kRevealDarkThemes = [
  "black",
  "league",
  "night",
  "blood",
  "moon",
  "dracula",
];

export const kRevealThemes = [...kRevealLightThemes, ...kRevealDarkThemes];

export async function revealTheme(
  format: Format,
  input: string,
  libDir: string,
  project: ProjectContext,
) {
  // metadata override to return
  const metadata: Metadata = {};

  // target revealDir
  const revealDir = join(libDir, "revealjs");

  // revealurl (optional)
  const revealJsUrl = format.metadata[kRevealJsUrl] as string | undefined;

  // we don't support remote versions b/c we need to compile the scss
  if (revealJsUrl && !isFileRef(revealJsUrl)) {
    throw new Error(
      "Invalid revealjs-url: " + revealJsUrl +
        " (remote urls are not supported)",
    );
  }

  // compute reveal url
  const revealUrl = pathWithForwardSlashes(revealDir);
  // escape to avoid pandoc markdown parsing from YAML default file
  // https://github.com/quarto-dev/quarto-cli/issues/9117
  metadata[kRevealJsUrl] = pandocNativeStr(revealUrl).mappedString().value;

  // copy reveal dir
  const revealSrcDir = revealJsUrl ||
    formatResourcePath("revealjs", "reveal");
  const revealDestDir = join(dirname(input), libDir, "revealjs");
  ["dist", "plugin"].forEach((dir) => {
    copyMinimal(join(revealSrcDir, dir), join(revealDestDir, dir));
  });

  // compile the theme for a mode (undefined if the deck has a single theme)
  const compileTheme = (themes: string[], mode?: "light" | "dark") =>
    compileRevealTheme(
      format,
      input,
      project,
      revealSrcDir,
      revealDestDir,
      themes,
      mode,
    );

  const darkDefault = revealDarkMode(format);
  const themes = resolveThemes(format.metadata?.[kTheme]);
  const light = await compileTheme(
    themes.light,
    darkDefault === undefined ? undefined : "light",
  );
  metadata[kTheme] = light.fileName;
  let initial = light;
  if (darkDefault !== undefined) {
    const dark = await compileTheme(themes.dark, "dark");
    initial = darkDefault ? dark : light;
    // variables for the theme links in template.html
    metadata[kRevealColorScheme] = {
      dark: dark.fileName,
      "light-mode": light.highlightingMode,
      "dark-mode": dark.highlightingMode,
      "dark-default": darkDefault,
    };
  }

  // return
  return {
    revealUrl,
    revealDestDir,
    metadata,
    [kTextHighlightingMode]: initial.highlightingMode,
  };
}

// Compile a theme into the theme dir of the deck
async function compileRevealTheme(
  format: Format,
  input: string,
  project: ProjectContext,
  revealSrcDir: string,
  revealDestDir: string,
  themes: string[],
  mode?: "light" | "dark",
) {
  // Resolve load paths
  const cssThemeDir = join(revealSrcDir, "css", "theme");
  const loadPaths = [
    join(cssThemeDir, "source"),
    join(cssThemeDir, "template"),
  ];

  const brandLayers: SassLayer[] = await brandRevealSassLayers(
    input,
    format,
    project,
    mode,
  );

  // theme is either user provided scss or something in our 'themes' dir
  // (note that standard reveal scss themes must be converted to quarto
  // theme format so they can participate in the pipeline)
  let usedBrandLayers = false;
  const themeLayers = themes
    .map(
      (theme) => {
        const themePath = join(relative(cwd(), dirname(input)), theme);
        if (theme === "brand") {
          usedBrandLayers = true;
          return brandLayers;
        } else if (existsSync(themePath)) {
          loadPaths.unshift(join(dirname(input), dirname(theme)));
          return [themeLayer(themePath)];
        } else {
          // alias revealjs theme names
          if (theme === "white") {
            theme = "default";
          } else if (theme === "black") {
            theme = "dark";
          }
          // read theme
          theme = formatResourcePath(
            "revealjs",
            join("themes", `${theme}.scss`),
          );
          return [themeLayer(theme)];
        }
      },
    ).flat();
  if (!usedBrandLayers) {
    themeLayers.unshift(...brandLayers);
  }
  // get any variables defined in yaml
  const yamlLayer: SassLayer = {
    uses: "",
    defaults: pandocVariablesToThemeScss(format.metadata, true),
    functions: "",
    mixins: "",
    rules: "",
  };

  // Inject the highlighting theme, if not adaptive
  const highlightingLayer = !hasAdaptiveTheme(format.pandoc)
    ? resolveTextHighlightingLayer(
      input,
      format,
      mode || "light",
    )
    : undefined;
  const userLayers = [yamlLayer];
  if (highlightingLayer) {
    userLayers.push(highlightingLayer);
  }
  userLayers.push(...themeLayers);

  // Quarto layers
  const quartoLayers = [
    quartoBaseLayer(format, true, true, false, true),
    quartoLayer(),
    quartoRevealBrandLayer(),
  ];
  if (mode) {
    // Keep pandoc from turning the link into a style element when resources
    // are embedded, as for the text highlighting styles in pandoc-html.ts:
    // the color scheme script switches links
    quartoLayers.push({
      uses: "",
      defaults: "",
      functions: "",
      mixins: "",
      rules: ".prevent-inlining { content: '</'; }",
    });
  }
  const titleSlideLayer = titleSlideScss(format);
  if (titleSlideLayer) {
    userLayers.unshift(titleSlideLayer);
  }

  // create sass bundle layers
  const bundleLayers: SassBundleLayers = {
    key: "reveal-theme",
    user: userLayers,
    quarto: mergeLayers(
      ...quartoLayers,
    ),
    framework: revealFrameworkLayer(revealSrcDir),
    loadPaths,
  };

  // compile sass
  const css = await compileSass([bundleLayers], project);
  // Remove sourcemap information
  cleanSourceMappingUrl(css);
  // convert from string to bytes
  const hash = await md5HashBytes(readFileSync(css));
  const fileName = `quarto-${hash}`;
  copyTo(
    css,
    join(revealDestDir, "dist", "theme", `${fileName}.css`),
  );

  const highlightingMode: "light" | "dark" =
    cssHasDarkModeSentinel(readTextFileSync(css)) ? "dark" : "light";
  return { fileName, highlightingMode };
}

// Themes for each slot: a deck with a single theme only uses the light one
function resolveThemes(theme: unknown): { light: string[]; dark: string[] } {
  const themeList = (value: unknown): string[] => {
    const list = (Array.isArray(value) ? value : [value]).filter((v) =>
      !!v
    ) as string[];
    return list.length > 0 ? list : ["default"];
  };
  if (theme && typeof theme === "object" && !Array.isArray(theme)) {
    const themes = theme as Record<string, unknown>;
    return { light: themeList(themes.light), dark: themeList(themes.dark) };
  }
  return { light: themeList(theme), dark: [] };
}

// Revealjs framework layer is supposed to be more files but:
// - Only mixins.scss and theme.scss are needed here
// - settings.scss is manually included in the quarto.scss file
// - exposer.scss is loaded in theme.scss and found through the loadPaths
function revealFrameworkLayer(revealDir: string): SassLayer {
  const readTemplate = (template: string) => {
    return readTextFileSync(
      join(revealDir, "css", "theme", "template", template),
    );
  };
  return {
    uses: "",
    defaults: "",
    functions: "",
    mixins: readTemplate("mixins.scss"),
    rules: readTemplate("theme.scss"),
  };
}

export function pandocVariablesToThemeScss(
  metadata: Metadata,
  asDefaults = false,
) {
  return pandocVariablesToRevealDefaults(metadata).map(
    (variable) => {
      return outputVariable(variable, asDefaults);
    },
  ).join("\n");
}

function pandocVariablesToRevealDefaults(
  metadata: Metadata,
): SassVariable[] {
  const explicitVars: SassVariable[] = [];

  // Helper for adding explicitly set variables
  const add = (
    defaults: SassVariable[],
    name: string,
    value?: unknown,
    formatter?: (val: unknown) => unknown,
  ) => {
    if (value) {
      const sassVar = sassVariable(name, value, formatter);
      defaults.push(sassVar);
    }
  };

  // Pass through to some theme variables variables
  add(explicitVars, "font-family-sans-serif", metadata["mainfont"], asCssFont);
  add(explicitVars, "font-family-monospace", metadata["monofont"], asCssFont);
  add(explicitVars, "presentation-font-size-root", metadata["fontsize"]);
  add(
    explicitVars,
    "presentation-line-height",
    metadata["linestretch"],
    asCssNumber,
  );
  add(explicitVars, "code-block-bg", metadata["monobackgroundcolor"]);

  // Non-pandoc options from front matter
  add(explicitVars, "code-block-height", metadata[kCodeBlockHeight]);
  return explicitVars;
}

function quartoLayer(): SassLayer {
  return sassLayerFile(formatResourcePath("revealjs", "quarto.scss"));
}

function themeLayer(theme: string): SassLayer {
  return sassLayerFile(theme);
}

function quartoRevealBrandLayer(): SassLayer {
  return sassLayerFile(
    resourcePath(join("formats", "revealjs", "brand", "brand.scss")),
  );
}
