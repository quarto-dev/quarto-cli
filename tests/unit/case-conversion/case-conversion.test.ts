/*
* case-conversion.test.ts
*
* Copyright (C) 2020-2023 Posit Software, PBC
*
*/

import { unitTest } from "../../test.ts";
import { assert } from "testing/asserts";
import {
  camelToKebab,
} from "../../../src/core/config.ts";

//https://github.com/quarto-dev/quarto-cli/issues/7358
// deno-lint-ignore require-await
unitTest("case convention - camelToKebab", async () => {
  assert(camelToKebab("fooBar") === "foo-bar", "Invalid camelToKebab conversion");
  assert(camelToKebab("fooBarBaz") === "foo-bar-baz", "Invalid camelToKebab conversion");
  assert(camelToKebab("fragmentInURL") === "fragment-in-url", "Invalid camelToKebab conversion");
  assert(camelToKebab("URLFragment") === "url-fragment", "Invalid camelToKebab conversion");
  assert(camelToKebab("isURLHTMLString") === "is-urlhtml-string", "Invalid camelToKebab conversion");
  assert(camelToKebab("isURLHTML") === "is-urlhtml", "Invalid camelToKebab conversion");
});

// https://github.com/quarto-dev/quarto-cli/issues/15451
// deno-lint-ignore require-await
unitTest("case convention - camelToKebab keeps existing hyphens", async () => {
  assert(camelToKebab("revealjs-myplugin") === "revealjs-myplugin", "Invalid camelToKebab conversion");
  assert(camelToKebab("revealjs-myPlugin") === "revealjs-my-plugin", "Invalid camelToKebab conversion");
  assert(camelToKebab("foo-Bar") === "foo-bar", "Invalid camelToKebab conversion");
  assert(camelToKebab("h2Level") === "h2-level", "Invalid camelToKebab conversion");
  assert(camelToKebab("caféOptions") === "café-options", "Invalid camelToKebab conversion");
});
