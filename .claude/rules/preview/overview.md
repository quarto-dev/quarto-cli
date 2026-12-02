---
paths:
  - "src/command/preview/**"
  - "src/project/serve/**"
  - "src/preview/**"
  - "src/core/http-devserver.ts"
  - "src/core/watch.ts"
  - "src/core/port.ts"
---

# Preview System

For how `quarto preview` works end-to-end — CLI entry, the branching logic in `cmd.ts`, single-file vs project preview lifecycle, and file watching — see `llm-docs/preview-architecture.md`.

## Verifying a preview change

`tests/smoke/preview/preview-reload.test.ts` starts `quarto preview` on a single document and `tests/smoke/preview/preview-project-reload.test.ts` on a generated website project (`src/project/serve/`); each connects a WebSocket client, edits a source file and expects `render:start`, `render:stop:true` and `reload`, then stops the server through its process group (POSIX, SIGTERM) or process tree (Windows, `taskkill /T`) and checks the port is released. They run on Linux, macOS and Windows. Run them for any change to the preview server, the dev server, the project serve path, the watchers or the port helpers. They do not cover the browser side of the reload, an external `serve:` command, or RStudio/VS Code integration: verify those manually with the `/quarto-preview-test` skill. Unit tests call preview internals directly, and the Playwright suite serves pre-rendered files with a static Python server (`tests/integration/playwright/src/fixture-server.py`). Keep throwaway harness scripts outside the repo; a reusable technique goes in that skill's `references/`, not in `tests/`.
