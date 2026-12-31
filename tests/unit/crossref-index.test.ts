/*
 * crossref-index.test.ts
 */

import { assertEquals } from "testing/asserts";
import { unitTest } from "../test.ts";
import { crossrefIndexForOutputFile } from "../../src/project/project-crossrefs.ts";

// deno-lint-ignore require-await
unitTest("crossref index is replaced, not rewritten in place", async () => {
  const dir = Deno.makeTempDirSync();
  try {
    crossrefIndexForOutputFile(dir, "a.qmd", "a.html");
    const index = `${dir}/.quarto/xref/INDEX`;
    const before = Deno.readTextFileSync(index);
    Deno.linkSync(index, `${dir}/old-index`);

    crossrefIndexForOutputFile(dir, "b.qmd", "b.html");

    assertEquals(Deno.readTextFileSync(`${dir}/old-index`), before);
    assertEquals(
      Object.keys(JSON.parse(Deno.readTextFileSync(index))),
      ["a.qmd", "b.qmd"],
    );
  } finally {
    Deno.removeSync(dir, { recursive: true });
  }
});
