/*
 * error.test.ts
 *
 * Copyright (C) 2026 Posit Software, PBC
 */

import { unitTest } from "../../../test.ts";
import { assertThrows } from "../../../asserts.ts";
import { assert, InternalError } from "../../../../src/core/lib/error.ts";

// deno-lint-ignore require-await
unitTest(
  "core/lib/error.ts - assert passes on true and throws on false",
  async () => {
    assert(true);
    assertThrows(() => assert(false), InternalError);
  },
);
