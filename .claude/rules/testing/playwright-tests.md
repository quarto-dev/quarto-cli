---
paths:
  - tests/integration/playwright/**/*.spec.ts
  - tests/integration/playwright/**/*.ts
---

# Playwright Tests

Browser-based tests for interactive features.
Tests live in `tests/integration/playwright/tests/`.

## Local Development Workflow

**Don't run `playwright-tests.test.ts` locally** - it renders ALL test documents which is slow.

Instead, follow this pattern:

```bash
# 1. Create/edit test documents
#    Location: tests/docs/playwright/<feature>/

# 2. Render the documents you're working on
./package/dist/bin/quarto render tests/docs/playwright/html/tabsets/test.qmd
# on windows
./package/dist/bin/quarto.cmd render tests/docs/playwright/html/tabsets/test.qmd

# 3. Run playwright from the playwright directory
cd tests/integration/playwright
npx playwright test html-tabsets.spec.ts     # Single test
npx playwright test --grep "tabset"          # Filter by name
```

## CI Execution

On CI, tests run via the wrapper which handles rendering:

```bash
./run-tests.sh integration/playwright-tests.test.ts
```

The wrapper (`playwright-tests.test.ts`):

1. Renders all `.qmd` in `docs/playwright/`
2. Installs multiplex server dependencies
3. Runs `npx playwright test`
4. Cleans up rendered output

The suite runs in dev and binary-mode CI.
Render spawns must use `quartoSpawnEnvOptions()` so a built Quarto cannot inherit dev-tree paths.
Browser assertions are ignored on Windows CI, so built-version CI has no Windows Playwright leg.

## Test Structure

Tests use `@playwright/test` framework:

```typescript
import { test, expect } from "@playwright/test";

test("Feature description", async ({ page }) => {
  await page.goto("/html/feature/test.html");

  const element = page.getByRole("tab", { name: "Tab 1" });
  await expect(element).toHaveClass(/active/);
  await element.click();
  await expect(page.locator("div.content")).toBeVisible();
});
```

### Parameterized Tests

When testing the same behavior across multiple formats or configurations, use `test.describe` with a test cases array instead of separate spec files.
See `html-math-katex.spec.ts` and `axe-accessibility.spec.ts` for examples.

```typescript
const testCases = [
  { format: 'html', url: '/html/feature.html' },
  { format: 'revealjs', url: '/revealjs/feature.html', shouldFail: 'reason (#issue)' },
];

test.describe('Feature across formats', () => {
  for (const { format, url, shouldFail } of testCases) {
    test(`${format} — feature works`, async ({ page }) => {
      if (shouldFail) test.fail();
      // shared test logic
    });
  }
});
```

**When to use:** Same assertion logic applied to multiple formats, output modes, or configurations.
Reduces file count and centralizes shared helpers.

### Expected Failures

Use `test.fail()` to document known failures.
Playwright inverts the result: the test passes if it fails, and flags if it unexpectedly passes (signaling the fix landed).

```typescript
test('Feature that is known broken', async ({ page }) => {
  // Brief explanation of why this fails and issue reference
  test.fail();
  // ... normal test logic
});
```

## Configuration

- **Config file:** `playwright.config.ts`
- **Base URL:** `http://127.0.0.1:<port>`, where the port is derived from the checkout's path (20000–29999) unless `QUARTO_PLAYWRIGHT_PORT` sets it (see `src/utils.ts`)
- **Test documents:** `tests/docs/playwright/<feature>/`
- **Test specs:** `tests/integration/playwright/tests/*.spec.ts`

## Web Server

Playwright runs `src/fixture-server.py` through `uv run` to serve `tests/docs/playwright/` on the fixture port, and stops it after the run.
The server binds the port exclusively and Playwright waits for the line it prints once bound (`wait.stdout`), not for the URL to answer, so a server already on the port is never used: the bind fails and the run stops with `Process from config.webServer was not able to start. Exit code: 1`.

**Several checkouts at once:** each checkout derives its own port, so worktrees can run Playwright at the same time with no setup. Another app on the port, or two checkouts whose derived ports collide, fail with the error above; set `QUARTO_PLAYWRIGHT_PORT` to a free port for that run. Don't start a second run from the same checkout: it fails on the same port, and even on another port both runs share `test-results/` (cleared when a run starts) and the HTML report. Use another checkout. To stop a run by hand, stop that run's process tree by its PID, never every `node` or `python` process, since other checkouts' runs and servers share those names.

The revealjs multiplex server has a fixed port, 1948, and a fixed socket ID (both set in `tests/docs/playwright/revealjs/multiplex.qmd`). Every run starts it, whatever specs it runs, and reuses it locally, so concurrent runs share one relay: two runs of `revealjs-multiplex.spec.ts` at once can drive each other's slides, and the run that started the relay stops it when it finishes, even while another run still uses it. Run `revealjs-multiplex.spec.ts` only while no other checkout is running Playwright.
Two runs started within the relay's startup time can both find port 1948 free and both launch it; the one that loses the bind can fail with the same `webServer` error, whatever specs it runs. If it does, rerun it.

## Best Practices

**For detailed examples and patterns, see [llm-docs/playwright-best-practices.md](../../llm-docs/playwright-best-practices.md)**

Key patterns for reliable tests:

- **Web-first assertions:** Use `expect(el).toContainText()`, `toBeAttached()`, `toHaveCSS()` instead of imperative DOM queries
- **Role-based selectors:** Prefer `getByRole('tab', { name: 'Page 2' })` over `locator('a[data-bs-target]')`
- **Non-unique selectors:** When using `.first()`, add comment explaining why selector may be non-unique and what you're testing
- **Completion signals:** Use `data-feature-complete` attributes in finally blocks instead of arbitrary delays

## Utilities

From `src/utils.ts`:

| Function                           | Purpose                   |
| ---------------------------------- | ------------------------- |
| `getUrl(path)`                     | Build full URL from path  |
| `ojsVal(page, name)`               | Get OJS runtime value     |
| `ojsRuns(page)`                    | Wait for OJS to finish    |
| `checkColor(element, prop, color)` | Verify CSS color          |
| `useDarkLightMode(mode)`           | Set color scheme for test |
| `tabKey(browserName, shift?)`      | Tab key for the browser (WebKit needs `Alt+Tab` to reach links and buttons) |
| `tabUntilFocused(page, browserName, target)` | Press Tab until `target` is focused; returns whether it got there |

## Environment Variables

| Variable                                   | Effect                             |
| ------------------------------------------ | ---------------------------------- |
| `QUARTO_PLAYWRIGHT_TESTS_SKIP_RENDER`      | Skip rendering (use existing HTML) |
| `QUARTO_PLAYWRIGHT_TESTS_SKIP_CLEANOUTPUT` | Keep rendered files after test     |
| `QUARTO_PLAYWRIGHT_PORT`                   | Fixture server port (default derived per checkout, 20000–29999) |
