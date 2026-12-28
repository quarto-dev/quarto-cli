import { unitTest } from "../test.ts";
import {buildGiscusThemeKeys, GiscusThemeToggleRecord} from "../../src/core/giscus.ts";
import { renderEjs } from "../../src/core/ejs.ts";
import { formatResourcePath } from "../../src/core/resources.ts";
import { join } from "../../src/deno_ral/path.ts";
import { assert, assertEquals, assertStringIncludes } from "../asserts.ts";


const l = (label:string):string => `"Giscus buildThemeKeys: ${label}`;

unitTest(l('when empty'), async () => {
    const expected:GiscusThemeToggleRecord = {baseTheme: 'light', altTheme: 'dark'};
    const actual:GiscusThemeToggleRecord = buildGiscusThemeKeys(false, '');
    assertEquals(expected, actual);
});

unitTest(l('when empty, with dark default'), async () => {
    const expected:GiscusThemeToggleRecord = {baseTheme: 'dark', altTheme: 'light'};
    const actual:GiscusThemeToggleRecord = buildGiscusThemeKeys(true, '');
    assertEquals(expected, actual);
});

unitTest(l('when string theme'), async () => {
    const expected:GiscusThemeToggleRecord = {baseTheme: 'fake-theme-key', altTheme: 'fake-theme-key'};
    const actual:GiscusThemeToggleRecord = buildGiscusThemeKeys(false, 'fake-theme-key');
    assertEquals(expected, actual);
})

unitTest(l('when record theme'), async () => {
    const expected:GiscusThemeToggleRecord = {baseTheme: 'fake-theme-key-light', altTheme: 'fake-theme-key-dark'};
    const actual:GiscusThemeToggleRecord = buildGiscusThemeKeys(false, {light: 'fake-theme-key-light', dark: 'fake-theme-key-dark'});
    assertEquals(expected, actual);
});

unitTest(l('when record theme, with dark default'), async () => {
    const expected:GiscusThemeToggleRecord = {baseTheme: 'fake-theme-key-light', altTheme: 'fake-theme-key-dark'};

    const actual:GiscusThemeToggleRecord = buildGiscusThemeKeys(true, {light: 'fake-theme-key-dark', dark: 'fake-theme-key-light'});
    assertEquals(expected, actual);
});

unitTest(l('when record theme, with only light specified'), async () => {
    const expected:GiscusThemeToggleRecord = {baseTheme: 'fake-theme-key-light', altTheme: 'dark'};

    const actual:GiscusThemeToggleRecord = buildGiscusThemeKeys(false, {light: 'fake-theme-key-light'});
    assertEquals(expected, actual);
});

const baseGiscusOptions = {
    repo: "quarto-dev/quarto-cli",
    "repo-id": "R_kgDOExample",
    category: "General",
    "category-id": "DIC_kwDOExample",
    mapping: "title",
    "reactions-enabled": true,
    "input-position": "top",
    baseTheme: "light",
    altTheme: "dark",
    language: "en",
};

unitTest("giscus.ejs sets script.dataset.loading when loading is configured", async () => {
    const html = renderEjs(
        formatResourcePath("html", join("giscus", "giscus.ejs")),
        { giscus: { ...baseGiscusOptions, loading: "lazy" }, darkMode: undefined },
    );
    assertStringIncludes(html, 'script.dataset.loading = "lazy";');
    assertStringIncludes(html, "script.dataset.theme = getTheme();");
});

unitTest("giscus.ejs omits script.dataset.loading when loading is not configured", async () => {
    const html = renderEjs(
        formatResourcePath("html", join("giscus", "giscus.ejs")),
        { giscus: { ...baseGiscusOptions }, darkMode: undefined },
    );
    assert(!html.includes("script.dataset.loading"));
    assertStringIncludes(html, "script.dataset.theme = getTheme();");
});
