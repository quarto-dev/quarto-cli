/*
 * check-render.ts
 *
 * Copyright (C) 2020-2022 Posit Software, PBC
 */

import { render } from "../render/render-shared.ts";
import type { RenderServiceWithLifetime } from "../render/types.ts";
import { notebookContext } from "../../render/notebook/notebook-context.ts";
import { singleFileProjectContext } from "../../project/types/single-file/single-file.ts";
import { withProjectCleanup } from "../../project/project-shared.ts";
import { writeTextFileSync } from "../../deno_ral/fs.ts";

/**
 * Options for test-rendering a document during check operations
 */
export interface CheckRenderOptions {
  /** Markdown content to render */
  content: string;
  /** Language identifier (e.g., "python", "r", "julia") */
  language: string;
  /** Render services for temp file management and rendering */
  services: RenderServiceWithLifetime;
}

/**
 * Result of a check render operation
 */
export interface CheckRenderResult {
  /** Whether the render succeeded */
  success: boolean;
  /** Error if render failed */
  error?: Error;
}

/**
 * Test-render a document for validation during check operations
 *
 * Creates a temporary file with the provided content, renders it with
 * appropriate engine settings, and returns success/failure status.
 * Used by checkInstallation implementations to verify engines work.
 */
export async function checkRender(
  options: CheckRenderOptions,
): Promise<CheckRenderResult> {
  const { content, services } = options;

  // Create temporary file
  const tempFile = services.temp.createFile({ suffix: ".qmd" });

  // Write content to file
  writeTextFileSync(tempFile, content);

  // Render with appropriate flags
  // Single-file context: the temp dir can sit beneath a project root, whose
  // config and input files have no bearing on the check render.
  const renderOptions = { services, flags: { quiet: true, executeDaemon: 0 } };
  const context = await singleFileProjectContext(
    tempFile,
    notebookContext(),
    renderOptions,
  );
  // We built the context, so we close it (render() does not close a context
  // it was given).
  const result = await withProjectCleanup(
    context,
    (context) => render(tempFile, renderOptions, context),
  );

  // Return simplified result
  return {
    success: !result.error,
    error: result.error,
  };
}
