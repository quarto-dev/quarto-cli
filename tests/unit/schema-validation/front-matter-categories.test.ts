/*
 * front-matter-categories.test.ts
 *
 * Copyright (C) 2026 Posit Software, PBC
 */

import { assertEquals } from "../../asserts.ts";
import { yamlValidationUnitTest } from "./utils.ts";
import { getFrontMatterSchema } from "../../../src/core/lib/yaml-schema/front-matter.ts";
import { readAndValidateYamlFromMappedString } from "../../../src/core/lib/yaml-schema/validated-yaml.ts";
import { asMappedString } from "../../../src/core/lib/mapped-text.ts";

const cases: [string, string, boolean][] = [
  ["empty", "categories:\n", true],
  ["empty list", "categories: []\n", true],
  ["string", "categories: news\n", true],
  ["number", "categories: 2024\n", true],
  ["mixed list", "categories: [2024, true, news]\n", true],
  ["map", "categories:\n  a: 1\n", false],
];

for (const [name, yaml, valid] of cases) {
  yamlValidationUnitTest(`front matter categories ${name}`, async () => {
    const schema = await getFrontMatterSchema();
    const { yamlValidationErrors } = await readAndValidateYamlFromMappedString(
      asMappedString(`title: Page\n${yaml}`),
      schema,
    );
    assertEquals(yamlValidationErrors.length === 0, valid, yaml);
  });
}
