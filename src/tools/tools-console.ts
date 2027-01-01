/*
 * cmd.ts
 *
 * Copyright (C) 2021-2022 Posit Software, PBC
 */
import * as colors from "../deno_ral/colors.ts";
import { Confirm, prompt, Select } from "cliffy/prompt/mod.ts";
import { Table } from "cliffy/table/mod.ts";
import { info, warning } from "../deno_ral/log.ts";

import {
  installableTool,
  installableTools,
  installTool,
  isDeprecatedTool,
  toolSummary,
  uninstallTool,
  updateTool,
} from "../tools/tools.ts";

import { withSpinner } from "../core/console.ts";
import {
  InstallableTool,
  RemotePackageInfo,
  ToolSummaryData,
} from "../tools/types.ts";

interface ToolInfo {
  key: string;
  tool: InstallableTool;
  installed: boolean;
  version?: string;
  latest: RemotePackageInfo;
}

export async function outputTools() {
  const toolRows: string[][] = [];
  const statusMsgs: string[] = [];

  // Reads the status
  const installStatus = (summary: ToolSummaryData): string => {
    if (summary.installed) {
      if (summary.installedVersion) {
        if (summary.installedVersion === summary.latestRelease.version) {
          return "Up to date";
        } else {
          return "Update available";
        }
      } else {
        return "External Installation";
      }
    } else {
      return "Not installed";
    }
  };

  const tools = await loadTools();
  for (const tool of tools) {
    const summary = await toolSummary(tool.key);
    if (summary) {
      toolRows.push([
        tool.key,
        installStatus(summary),
        summary.installedVersion || "---",
        summary.latestRelease.version,
      ]);

      if (summary.configuration.status !== "ok") {
        statusMsgs.push(
          `${summary.configuration.message}`,
        );
      }
    }
  }

  info("");
  const table = new Table().header([
    colors.bold("Tool"),
    colors.bold("Status"),
    colors.bold("Installed"),
    colors.bold("Latest"),
  ]).body(
    toolRows,
  ).padding(5);
  info(table.toString());
  statusMsgs.forEach((msg) => {
    warning(msg);
  });
}

export async function loadTools(): Promise<ToolInfo[]> {
  let sorted: ToolInfo[] = [];
  await withSpinner({ message: "Inspecting tools" }, async () => {
    const toolInfos = [];
    for (const key of installableTools()) {
      const tool = installableTool(key);
      const installed = await tool.installed();
      if (!installed && isDeprecatedTool(key)) continue;
      const version = await tool.installedVersion();
      const latest = await tool.latestRelease();
      toolInfos.push({ key, tool, version, installed, latest });
    }

    sorted = toolInfos.sort((tool1, tool2) => {
      return tool1.tool.name.localeCompare(tool2.tool.name);
    });
  });
  return sorted;
}

export async function afterConfirm(
  message: string,
  action: () => Promise<void>,
  prompt?: boolean,
) {
  if (prompt !== false) {
    const confirmed: boolean = await Confirm.prompt(
      {
        message,
        default: true,
      },
    );
    if (confirmed) {
      info("");
      return action();
    } else {
      return Promise.resolve();
    }
  } else {
    return action();
  }
}

export const removeTool = (
  toolname: string,
  prompt?: boolean,
  updatePath?: boolean,
) => {
  return afterConfirm(
    `Are you sure you'd like to remove ${toolname}?`,
    () => {
      return uninstallTool(toolname, updatePath);
    },
    prompt,
  );
};

export async function updateOrInstallTool(
  tool: string,
  action: "update" | "install",
  prompt?: boolean,
  updatePath?: boolean,
) {
  // Deprecation: redirect chromium → chrome-headless-shell
  if (tool.toLowerCase() === "chromium") {
    warning(
      "'chromium' is deprecated. Installing 'chrome-headless-shell' instead.\n" +
        "Please update your scripts to use 'quarto install chrome-headless-shell'.",
    );
    if (action === "update") {
      // Check if chrome-headless-shell is already present to pick the right action
      const chsSummary = await toolSummary("chrome-headless-shell");
      const redirectAction = chsSummary?.installed ? "update" : "install";
      // Uninstall legacy chromium before delegating to chrome-headless-shell.
      // We can't do this after because installTool/updateTool call Deno.exit.
      const legacyTool = installableTool("chromium");
      if (legacyTool && await legacyTool.installed()) {
        await uninstallTool("chromium");
      }
      return updateOrInstallTool("chrome-headless-shell", redirectAction, prompt, updatePath);
    }
    return updateOrInstallTool("chrome-headless-shell", "install", prompt, updatePath);
  }

  const summary = await toolSummary(tool);

  if (action === "update") {
    if (!summary?.installed) {
      return afterConfirm(
        `${tool} is not installed. Do you want to install it now?`,
        () => {
          return installTool(tool, updatePath, summary?.latestRelease);
        },
        prompt,
      );
    } else {
      if (summary.installedVersion === undefined) {
        info(
          `${tool} was not installed using Quarto. Please use the tool that you used to install ${tool} instead.`,
        );
      } else if (summary.installedVersion === summary.latestRelease.version) {
        info(`${tool} is already up to date.`);
      } else {
        return afterConfirm(
          `Do you want to update ${tool} from ${summary.installedVersion} to ${summary.latestRelease.version}?`,
          () => {
            return updateTool(tool, summary);
          },
          prompt,
        );
      }
    }
  } else {
    if (summary && summary.installed) {
      if (summary.installedVersion === summary.latestRelease.version) {
        info(`${tool} is already installed and up to date.`);
      } else {
        return afterConfirm(
          `${tool} is already installed. Do you want to update to ${summary.latestRelease.version}?`,
          () => {
            return updateTool(tool, summary);
          },
          prompt,
        );
      }
    } else {
      return installTool(tool, updatePath, summary?.latestRelease);
    }
  }
}

export async function selectTool(
  toolsInfo: ToolInfo[],
  action: "install" | "update" | "remove",
) {
  const name = (toolInfo: ToolInfo) => {
    if (action === "install" || action == "update") {
      if (toolInfo.installed) {
        return `${toolInfo.tool.name}${
          toolInfo.version ? " (" + toolInfo.version + " installed)" : ""
        }`;
      } else {
        return `${toolInfo.tool.name}${
          toolInfo.latest.version ? " (" + toolInfo.latest.version + ")" : ""
        }`;
      }
    } else {
      if (!toolInfo.installed) {
        return `${toolInfo.tool.name} (not installed)`;
      } else {
        return `${toolInfo.tool.name}${
          toolInfo.version ? " (" + toolInfo.version + " installed)" : ""
        }`;
      }
    }
  };

  const result = await prompt([{
    name: "tool",
    message: `Select a tool to ${action}`,
    options: toolsInfo.map((toolInfo) => {
      return {
        name: name(toolInfo),
        value: toolInfo.key,
        disabled: action === "install"
          ? toolInfo.installed
          : !toolInfo.installed,
      };
    }),
    type: Select,
  }]);
  return result.tool;
}
