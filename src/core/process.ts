/*
 * process.ts
 *
 * Copyright (C) 2020-2022 Posit Software, PBC
 */

import { MuxAsyncIterator } from "async";
import { debug, info } from "../deno_ral/log.ts";
import {
  type ChildProcess,
  spawn,
  type SpawnOptions,
  type StdioOption,
  writeStderrSync,
  writeStdoutSync,
} from "../deno_ral/process.ts";
import { onCleanup } from "./cleanup.ts";
import { ProcessResult } from "./process-types.ts";

const processList = new Map<number, ChildProcess>();
let processCount = 0;
let cleanupRegistered = false;

export function registerForExitCleanup(process: ChildProcess) {
  // The registry is only killed by a handler that execProcess used to be the
  // sole installer of, so registering a process was not on its own enough to
  // have it cleaned up. Install it here too: a command that spawns a browser
  // and never shells out (`quarto call axe`) must still not orphan it on
  // Ctrl-C.
  ensureCleanup();
  const thisProcessId = ++processCount; // don't risk repeated PIDs
  processList.set(thisProcessId, process);
  return thisProcessId;
}

export function unregisterForExitCleanup(processId: number) {
  processList.delete(processId);
}

function ensureCleanup() {
  if (!cleanupRegistered) {
    cleanupRegistered = true;
    onCleanup(() => {
      for (const process of processList.values()) {
        try {
          process.kill();
        } catch (error) {
          info("Error occurred during cleanup: " + error);
        }
      }
    });
  }
}

// How long execProcess waits for a child it stopped because Quarto's own
// reader went away.
const kReaderGoneGraceMs = 2000;

export type ExecProcessOptions = SpawnOptions & {
  cmd: string;
};

export async function execProcess(
  options: ExecProcessOptions,
  stdin?: string,
  mergeOutput?: "stderr>stdout" | "stdout>stderr",
  stderrFilter?: (output: string) => string,
  respectStreams?: boolean,
  timeout?: number,
): Promise<ProcessResult> {
  const withTimeout = <T>(promise: Promise<T>): Promise<T> => {
    if (!timeout) {
      return promise;
    }
    // Clear the timer once the race settles: a process that wins must not
    // leave it armed for the rest of `timeout`.
    let timer: ReturnType<typeof setTimeout> | undefined;
    return Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("Process timed out")),
          timeout,
        );
      }),
    ]).finally(() => clearTimeout(timer));
  };
  ensureCleanup();
  // define process
  try {
    debug(`[execProcess] ${[options.cmd, ...(options.args || [])].join(" ")}`);
    // stdout/stderr are always piped here; "inherit" is implemented below by
    // processOutput so that output can be captured and echoed at once.
    const process = spawn(options.cmd, {
      args: options.args,
      cwd: options.cwd,
      env: options.env,
      clearEnv: options.clearEnv,
      detached: options.detached,
      signal: options.signal,
      stdin: stdin !== undefined ? "piped" : (options.stdin ?? "inherit"),
      stdout: "piped",
      stderr: "piped",
    });
    const thisProcessId = registerForExitCleanup(process);

    if (stdin !== undefined) {
      if (!process.stdin) {
        unregisterForExitCleanup(thisProcessId);
        throw new Error("Process stdin not available");
      }
      const stdinWriter = process.stdin.getWriter();
      // write in 4k chunks (deno observed to overflow at > 64k)
      const kWindowSize = 4096;
      const buffer = new TextEncoder().encode(stdin);
      let offset = 0;
      try {
        while (offset < buffer.length) {
          const end = Math.min(offset + kWindowSize, buffer.length);
          const window = buffer.subarray(offset, end);
          await stdinWriter.write(window);
          offset += window.byteLength;
        }
      } catch (e) {
        // The child exited (or closed stdin) before reading all of its input:
        // a broken pipe. Its exit status reports any real problem, and its
        // output still has to be read, or both pipes stay open and the
        // child's own error is replaced by the pipe error.
        debug(`[execProcess] stdin.write() rejected: ${e}`);
      } finally {
        stdinWriter.releaseLock();
      }
      try {
        await process.stdin.close();
      } catch (e) {
        // The child may have closed its read end of the pipe before our
        // close() completed (e.g. exited fast, failed to spawn). The
        // resulting "Writable stream is closed or errored." is not a
        // failure of execProcess — the child's exit status reflects any
        // real problem. Swallow it so it doesn't escape as an unhandled
        // rejection that aborts the process. See #14445.
        debug(`[execProcess] stdin.close() rejected: ${e}`);
      }
    }

    let stdoutText = "";
    let stderrText = "";
    let stoppedForReaderGone = false;

    // If the caller requests, merge the output into a single stream. This single stream will
    // follow the runoption for that stream (e.g. inherit, pipe, etc...)
    if (mergeOutput) {
      // This multiplexer that holds the async streams and merges their results
      const multiplexIterator = new MuxAsyncIterator<
        Uint8Array
      >();

      // Add streams to the multiplexer
      const addStream = (
        iterator: AsyncIterableIterator<Uint8Array>,
        filter?: (output: string) => string,
      ) => {
        multiplexIterator.add(filteredAsyncIterator(iterator, filter));
      };

      addStream(process.stdout!.values());
      addStream(process.stderr!.values(), stderrFilter);

      // Process the output
      const allOutput = await processOutput(
        multiplexIterator,
        mergeOutput === "stderr>stdout" ? options.stdout : options.stderr,
      );

      // Provide the output in whichever result the user requested
      if (mergeOutput === "stderr>stdout") {
        stdoutText = allOutput;
      } else {
        stderrText = allOutput;
      }
    } else {
      // Process the streams independently. Once Quarto's own reader is gone,
      // stop the child and cancel both readers: that closes our end of its
      // pipes, so our pending reads end at once and the child (or a worker
      // that inherited the pipes) meets a broken pipe on its next write.
      const promises: Promise<void>[] = [];
      const readers: ReadableStreamDefaultReader<Uint8Array>[] = [];
      const read = (stream: ReadableStream<Uint8Array>) => {
        const reader = stream.getReader();
        readers.push(reader);
        return readerChunks(reader);
      };
      const stop = () => {
        if (stoppedForReaderGone) {
          return;
        }
        stoppedForReaderGone = true;
        try {
          process.kill();
        } catch {
          // already exited
        }
        for (const reader of readers) {
          reader.cancel().catch(() => {});
        }
      };

      if (process.stdout !== null) {
        promises.push(
          processOutput(
            read(process.stdout),
            options.stdout,
            respectStreams ? "stdout" : undefined,
            stop,
          ).then((text) => {
            stdoutText = text;
          }),
        );
      }

      if (process.stderr != null) {
        const chunks = read(process.stderr);
        const iterator = stderrFilter
          ? filteredAsyncIterator(chunks, stderrFilter)
          : chunks;
        promises.push(
          processOutput(
            iterator,
            options.stderr,
            respectStreams ? "stderr" : undefined,
            stop,
          ).then((text) => {
            stderrText = text;
          }),
        );
      }
      await withTimeout(Promise.all(promises));
    }

    if (stoppedForReaderGone) {
      // A child that ignores SIGTERM (POSIX) and no longer writes would keep
      // us waiting forever. Give up on its status after a grace period
      // without killing it; it leaves the exit-cleanup list when it ends.
      let graceTimer: ReturnType<typeof setTimeout> | undefined;
      const status = await Promise.race([
        process.status,
        new Promise<undefined>((r) => {
          graceTimer = setTimeout(() => r(undefined), kReaderGoneGraceMs);
        }),
      ]);
      clearTimeout(graceTimer);
      if (status === undefined) {
        debug(`[execProcess] child still running after its reader went away`);
        process.status.then(() => unregisterForExitCleanup(thisProcessId));
        return { success: false, code: 1, stdout: stdoutText, stderr: stderrText };
      }
      unregisterForExitCleanup(thisProcessId);
      return {
        success: status.success,
        code: status.code,
        stdout: stdoutText,
        stderr: stderrText,
      };
    }

    // await result
    const status = await withTimeout(process.status);

    unregisterForExitCleanup(thisProcessId);

    debug(`[execProcess] Success: ${status.success}, code: ${status.code}`);

    return {
      success: status.success,
      code: status.code,
      stdout: stdoutText,
      stderr: stderrText,
    };
  } catch (e) {
    if (!(e instanceof Error)) {
      throw e;
    }
    throw new Error(`Error executing '${options.cmd}': ${e.message}`);
  }
}

export function processSuccessResult(): ProcessResult {
  return {
    success: true,
    code: 0,
  };
}

// Re-encodes a byte stream so each yielded chunk holds whole characters: a
// multi-byte character split across two reads is held back until complete.
// Chunks that decode to no text yet are skipped, so the filter never sees "".
async function* filteredAsyncIterator(
  iterator: AsyncIterable<Uint8Array>,
  filter?: (output: string) => string,
): AsyncGenerator<Uint8Array> {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const encode = (text: string) =>
    encoder.encode(filter ? filter(text) : text);
  for await (const chunk of iterator) {
    const text = decoder.decode(chunk, { stream: true });
    if (text !== "") {
      yield encode(text);
    }
  }
  const tail = decoder.decode();
  if (tail !== "") {
    yield encode(tail);
  }
}

// Yields a reader's chunks until it is done. Unlike `stream.values()`, a read
// pending on this reader ends as soon as the reader is cancelled. A consumer
// that stops early (break, or a throw such as a failing stderrFilter) cancels
// the reader, as `values()` would, so the child is not left writing into a
// pipe nobody reads.
async function* readerChunks(
  reader: ReadableStreamDefaultReader<Uint8Array>,
): AsyncGenerator<Uint8Array> {
  let finished = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        finished = true;
        return;
      }
      yield value;
    }
  } finally {
    if (!finished) {
      reader.cancel().catch(() => {});
    }
  }
}

// Processes ouptut from an interator (stderr, stdout, etc...)
// With `which`, a short write means the reader of our own stream went away
// (`quarto run script | head`): onReaderGone() stops the child, so its
// output ends instead of accumulating.
async function processOutput(
  iterator: AsyncIterable<Uint8Array>,
  output?: StdioOption,
  which?: "stdout" | "stderr",
  onReaderGone?: () => void,
): Promise<string> {
  const decoder = new TextDecoder();
  let outputText = "";
  const accept = (text: string) => {
    if (text === "") {
      return;
    }
    if ((output === "inherit" || output === undefined) && !which) {
      info(text, { newline: false });
    }
    outputText += text;
  };
  const write = which === "stdout"
    ? writeStdoutSync
    : which === "stderr"
    ? writeStderrSync
    : undefined;
  for await (const chunk of iterator) {
    if (
      write && (output === "inherit" || output === undefined) &&
      write(chunk) < chunk.length
    ) {
      onReaderGone?.();
      break;
    }
    accept(decoder.decode(chunk, { stream: true }));
  }
  accept(decoder.decode());
  return outputText;
}
