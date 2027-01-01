/*
 * main.ts
 *
 * Utilities for main() functions (setup, cleanup, etc)
 *
 * Copyright (C) 2022 Posit Software, PBC
 */

import { initializeLogger, logError, logOptions } from "./log.ts";
import { Args } from "../deno_ral/flags.ts";
import { parse } from "../deno_ral/flags.ts";
import { exitWithCleanup } from "./cleanup.ts";
import {
  captureFileReads,
  type MetricsKeys,
  reportPerformanceMetrics,
} from "./performance/metrics.ts";
import { makeTimedFunctionAsync } from "./performance/function-times.ts";
import { args as processArgs, onSignal } from "../deno_ral/process.ts";
import { convertCombinedLuaProfileToCSV } from "./performance/perfetto-utils.ts";
import { env } from "../deno_ral/env.ts";

type Runner = (args: Args) => Promise<unknown>;
export async function mainRunner(runner: Runner) {
  try {
    // Parse the raw args to read globals and initialize logging
    const args = parse(processArgs());
    await initializeLogger(logOptions(args));

    // install termination signal handlers (SIGTERM is a no-op on Windows,
    // where Deno maps console interruption to SIGINT)
    onSignal("SIGINT", abend);
    onSignal("SIGTERM", abend);

    const metricEnv = env.get("QUARTO_REPORT_PERFORMANCE_METRICS");
    if (metricEnv === "true" || metricEnv?.split(",").includes("fileReads")) {
      captureFileReads();
    }

    const main = makeTimedFunctionAsync("main", async () => {
      return await runner(args);
    });
    await main();

    // if profiling, wait for 10 seconds before quitting
    if (env.get("QUARTO_TS_PROFILE") !== undefined) {
      console.log("Program finished. Turn off the Chrome profiler now!");
      console.log("Waiting for 10 seconds ...");
      await new Promise((resolve) => setTimeout(resolve, 10000));
    }

    const combinedLuaProfile = env.get("QUARTO_COMBINED_LUA_PROFILE");
    if (combinedLuaProfile) {
      convertCombinedLuaProfileToCSV(combinedLuaProfile);
    }

    if (metricEnv !== undefined) {
      if (metricEnv !== "true") {
        reportPerformanceMetrics(metricEnv.split(",") as MetricsKeys[]);
      } else {
        reportPerformanceMetrics();
      }
    }

    exitWithCleanup(0);
  } catch (e) {
    if (e) {
      logError(e);
    }
  } finally {
    abend();
  }
}

function abend() {
  exitWithCleanup(1);
}
