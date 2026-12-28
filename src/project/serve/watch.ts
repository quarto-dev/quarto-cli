/*
 * watch.ts
 *
 * Copyright (C) 2020-2022 Posit Software, PBC
 */

import { join, relative } from "../../deno_ral/path.ts";
import { existsSync, readTextFileSync } from "../../deno_ral/fs.ts";

import * as ld from "../../core/lodash.ts";

import { normalizePath, pathWithForwardSlashes } from "../../core/path.ts";
import { md5HashAsync, md5HashSync } from "../../core/hash.ts";

import { logError } from "../../core/log.ts";
import { isRevealjsOutput } from "../../config/format.ts";

import {
  kProjectLibDir,
  kProjectWatchInputs,
  ProjectContext,
} from "../../project/types.ts";
import { projectOutputDir } from "../../project/project-shared.ts";
import { projectContext } from "../../project/project-context.ts";
import { NotebookContext } from "../../render/notebook/notebook-types.ts";

import { ProjectWatcher, ServeOptions } from "./types.ts";
import { httpDevServer } from "../../core/http-devserver.ts";
import { RenderOptions } from "../../command/render/types.ts";
import { renderProject } from "../../command/render/project.ts";
import { render } from "../../command/render/render-shared.ts";
import { renderServices } from "../../command/render/render-services.ts";

import { isRStudio } from "../../core/platform.ts";
import { inputTargetIndexForOutputFile } from "../../project/project-index.ts";
import { isPdfContent } from "../../core/mime.ts";
import { ServeRenderManager } from "./render.ts";
import { existsSync1 } from "../../core/file.ts";
import { watchForFileChanges } from "../../core/watch.ts";
import {
  createExtensionContext,
  extensionFilesFromDirs,
} from "../../extension/extension.ts";
import { notebookContext } from "../../render/notebook/notebook-context.ts";

// Build the new context before dropping the old one, so a failed rebuild
// (for example a broken _quarto.yml saved during preview) keeps the preview
// running on the previous context.
export async function refreshProjectContext(
  project: ProjectContext,
  nbContext: NotebookContext,
  renderOptions: RenderOptions,
): Promise<ProjectContext> {
  try {
    const next = await projectContext(
      project.dir,
      nbContext,
      // The preview's services live for the whole session, and their extension
      // cache would return the _extension.yml read at startup.
      {
        ...renderOptions,
        services: {
          ...renderOptions.services,
          extension: createExtensionContext(),
        },
      },
      false,
    );
    if (next) {
      project.cleanup();
      return next;
    }
  } catch (e) {
    logError(e);
  }
  return project;
}

export interface WatchChanges {
  config: boolean;
  output: boolean;
  reloadTarget?: string;
}

// Debounced handler for watch changes that accumulates the requested changes
// across calls: a bare debounce keeps only the latest call's arguments, so a
// render-driven reload landing within the window would discard a pending
// config refresh (config: true) or full project render (output: false).
export function debouncedWatchChanges(
  handler: (changes: WatchChanges) => Promise<void>,
  wait: number,
): (changes: WatchChanges) => void {
  let pending: WatchChanges | undefined;
  const debounced = ld.debounce(() => {
    const changes = pending!;
    pending = undefined;
    return handler(changes);
  }, wait);
  return (changes: WatchChanges) => {
    pending = {
      config: pending?.config || changes.config,
      output: (pending?.output ?? true) && changes.output,
      reloadTarget: changes.reloadTarget ?? pending?.reloadTarget,
    };
    debounced();
  };
}

export function watchProject(
  project: ProjectContext,
  extensionDirs: string[],
  resourceFiles: string[],
  renderOptions: RenderOptions,
  pandocArgs: string[],
  options: ServeOptions,
  renderingOnReload: boolean,
  renderManager: ServeRenderManager,
  stopServer: VoidFunction,
): Promise<ProjectWatcher> {
  const flags = renderOptions.flags;
  // helper to refresh project config
  const refreshProjectConfig = async () => {
    project = await refreshProjectContext(
      project,
      notebookContext(),
      renderOptions,
    );
  };

  // proj dir
  const projDir = normalizePath(project.dir);
  const projDirHidden = projDir + "/.";

  // output dir
  const outputDir = projectOutputDir(project);

  // lib dir
  const libDirConfig = project.config?.project[kProjectLibDir];
  const libDirSource = libDirConfig
    ? join(project.dir, libDirConfig)
    : undefined;

  // is this a resource file?
  const isResourceFile = (path: string) => {
    // exclude libdir
    if (libDirSource && path.startsWith(libDirSource)) {
      return false;
    } else {
      // check project resources and resources derived from
      // indvidual files
      return project.files.resources?.includes(path) ||
        resourceFiles.includes(path);
    }
  };

  // is this an extension file
  const extensionFiles = extensionFilesFromDirs(extensionDirs);
  const isExtensionFile = (path: string) => {
    return extensionFiles.includes(path);
  };

  // is this an input file?
  const isInputFile = (path: string) => {
    return project.files.input.includes(path);
  };

  // track rendered inputs and outputs so we don't double render if the file notifications are chatty
  const rendered = new Map<string, string>();

  // handle a watch event (return true if a reload should occur)
  const handleWatchEvent = async (
    event: Deno.FsEvent,
  ): Promise<WatchChanges | undefined> => {
    try {
      const paths = ld.uniq(
        event.paths
          // filter out paths in hidden folders (e.g. .quarto, .git, .Rproj.user)
          .filter((path) => !path.startsWith(projDirHidden))
          // filter out the output dir if its distinct from the project dir
          .filter((path) =>
            outputDir === project.dir || !path.startsWith(outputDir)
          ),
      );

      // return if there are no paths
      if (paths.length === 0) {
        return;
      }

      if (["modify", "create"].includes(event.kind)) {
        // an extension file can share a poll event with changed inputs, so
        // detect it before the input branch below returns early
        const extensionFile = paths.some(isExtensionFile);

        // render changed input files (if we are watching). then
        // arrange for client reload
        if (options[kProjectWatchInputs]) {
          // get inputs (filter by whether the last time we rendered
          // this input had the exact same content hash)
          const inputs = paths.filter(isInputFile).filter(existsSync1).filter(
            (input: string) => {
              return !rendered.has(input) ||
                rendered.get(input) !==
                  md5HashSync(readTextFileSync(input));
            },
          );
          if (inputs.length) {
            // render (a reused notebook context has stale outputs, #13464)
            const services = renderServices(notebookContext());
            try {
              const result = await renderManager.submitRender(async () => {
                // A changed extension file invalidates the extension metadata
                // merged into the project context, so refresh it in this same
                // queue slot, before the invalidation loop and the render.
                if (extensionFile) {
                  await refreshProjectConfig();
                }
                // Invalidate the persistent project context's cache for
                // each changed input. The HTTP-handler render in
                // serve.ts reuses watcher.project() with its long-lived
                // fileInformationCache; without this invalidation,
                // projectResolveFullMarkdownForFile returns the pre-edit
                // expanded markdown and the regenerated HTML keeps the
                // stale body (#10392). The invalidation runs inside the
                // render queue so it is serialized with any in-flight
                // render — invalidateForFile may delete a transient
                // .quarto_ipynb, and running it outside the queue could
                // race with a concurrent HTTP-handler render that is
                // still reading that notebook.
                for (const input of inputs) {
                  project.fileInformationCache?.invalidateForFile(input);
                }
                if (inputs.length > 1) {
                  return renderProject(
                    project!,
                    {
                      services,
                      progress: true,
                      flags,
                      pandocArgs,
                      previewServer: true,
                    },
                    inputs,
                  );
                } else {
                  return render(inputs[0], {
                    services,
                    flags,
                    pandocArgs: pandocArgs,
                    previewServer: true,
                  });
                }
              });

              if (result.error) {
                result.context.cleanup();
                renderManager.onRenderError(result.error);
                return undefined;
              }
              // record rendered hash
              for (const input of inputs.filter(existsSync1)) {
                rendered.set(
                  input,
                  await md5HashAsync(readTextFileSync(input)),
                );
              }
              renderManager.onRenderResult(
                result,
                extensionDirs,
                resourceFiles,
                project!,
              );

              // Filter out supplmental files (e.g. files that were injected as supplements)
              // to the render. Instead, we should return the first non-supplemental file.
              // Example of supplemental file is a user rendering a post that appears in a listing
              // - the listing will be added as a supplement since changes in the post may change the
              // listing itself
              const nonSupplementalFiles = result.files.filter(
                (renderResultFile) => {
                  return !renderResultFile.supplemental;
                },
              );
              result.context.cleanup();

              return {
                config: false,
                output: true,
                reloadTarget: (nonSupplementalFiles.length &&
                    !isPdfContent(nonSupplementalFiles[0].file))
                  ? join(outputDir, nonSupplementalFiles[0].file)
                  : undefined,
              };
            } finally {
              services.cleanup();
            }
          }
        }

        const configFile = paths.some((path: string) =>
          (project.files.config || []).includes(path)
        );
        const inputFileRemoved = project.files.input.some((file) =>
          !existsSync(file)
        );
        const configResourceFile = paths.some((path: string) =>
          (project.files.configResources || []).includes(path) &&
          !project.files.input.includes(path)
        );
        const resourceFile = paths.some(isResourceFile);

        const reload = configFile || configResourceFile ||
          resourceFile || extensionFile ||
          inputFileRemoved;

        if (reload) {
          return {
            config: configFile || configResourceFile || inputFileRemoved ||
              extensionFile,
            output: false,
          };
        } else {
          return;
        }
      } else {
        return;
      }
    } catch (e) {
      logError(e);
      return;
    }
  };

  // http devserver
  const devServer = httpDevServer(
    options.timeout!,
    () => renderManager.isRendering(),
    stopServer,
  );

  // debounced function for notifying all clients of a change
  // (ensures that we wait for bulk file copying to complete
  // before triggering the reload)
  const reloadClients = debouncedWatchChanges(async (changes) => {
    const services = renderServices(notebookContext());
    try {
      // fully render project if we aren't already rendering on reload (e.g. for pdf)
      if (!changes.output && !renderingOnReload) {
        const result = await renderManager.submitRender(async () => {
          // refresh in the same queue slot, so the render below reads the
          // swapped context and no in-flight render loses it mid-render
          await refreshProjectConfig();
          return renderProject(
            project,
            {
              services,
              useFreezer: true,
              devServerReload: true,
              flags,
              pandocArgs,
              previewServer: true,
            },
          );
        });
        if (result.error) {
          renderManager.onRenderError(result.error);
        } else {
          renderManager.onRenderResult(
            result,
            extensionDirs,
            resourceFiles,
            project,
          );
        }
      }

      // refresh config if necess (on the render queue, so the context swap
      // cannot race an in-flight render)
      if (changes.config) {
        await renderManager.submit(refreshProjectConfig);
      }

      // if this is a reveal presentation running inside rstudio then bail
      // because rstudio is handling preview separately
      let reloadTarget = changes.reloadTarget || "";
      if (reloadTarget && await preventReload(project, reloadTarget, options)) {
        return;
      }

      // verify that its okay to reload this file
      if (reloadTarget && options.navigate) {
        if (reloadTarget.startsWith(outputDir)) {
          reloadTarget = relative(outputDir, reloadTarget);
        } else {
          reloadTarget = relative(projDir, reloadTarget);
        }
        if (existsSync(join(outputDir, reloadTarget))) {
          reloadTarget = "/" + pathWithForwardSlashes(reloadTarget);
        } else {
          reloadTarget = "";
        }
      } else {
        reloadTarget = "";
      }

      // reload clients
      devServer.reloadClients(reloadTarget);
    } catch (e) {
      logError(e);
    } finally {
      services.cleanup();
    }
  }, 100);

  // create and run polling fs watcher. we dynamically return the files to watch
  // based on the current project inputs/config/resources
  const watcher = watchForFileChanges(() => {
    return ld.uniq([
      ...project.files.input,
      ...(project.files.resources || []),
      ...(project.files.config || []),
      ...(project.files.configResources || []),
      ...resourceFiles, // statically computed at project startup
      ...extensionFiles, // statically computed at project startup
    ]) as string[];
  });
  const watchForChanges = async () => {
    for await (const event of watcher) {
      const result = await handleWatchEvent(event);
      if (result) {
        reloadClients(result);
      }
    }
  };
  watchForChanges();

  // return watcher interface
  return Promise.resolve({
    handle: (req: Request) => {
      return devServer.handle(req);
    },
    request: devServer.request,
    injectClient: (
      req: Request,
      file: Uint8Array,
      inputFile?: string,
      contentType?: string,
    ) => {
      return devServer.injectClient(req, file, inputFile, contentType);
    },
    clientHtml: (req: Request, inputFile?: string) => {
      return devServer.clientHtml(req, inputFile);
    },
    hasClients: () => devServer.hasClients(),
    reloadClients: (output: boolean, reloadTarget?: string) => {
      reloadClients({
        config: false,
        output,
        reloadTarget,
      });
      return Promise.resolve();
    },
    project: () => project,
    refreshProject: async () => {
      await renderManager.submit(refreshProjectConfig);
      return project;
    },
  });
}

interface WatcherOptions {
  paths: string | string[];
  options?: { recursive: boolean };
}

async function preventReload(
  project: ProjectContext,
  lastHtmlFile: string,
  options: ServeOptions,
) {
  // if we are in rstudio with watchInputs off then we are using rstudio tooling
  // for the site preview -- in this case presentations are going to be handled
  // separately by the presentation pane
  if (isRStudio() && !options[kProjectWatchInputs]) {
    const index = await inputTargetIndexForOutputFile(
      project,
      relative(projectOutputDir(project), lastHtmlFile),
    );
    if (index) {
      return isRevealjsOutput(Object.keys(index.formats)[0]);
    }
  }

  return false;
}
