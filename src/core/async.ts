/*
* async.ts
*
* Copyright (C) 2020-2022 Posit Software, PBC
*
*/

export const sleep = (delay: number) => {
  return new Promise((resolve) => {
    setTimeout(resolve, delay);
  });
};

/**
 * A sleep whose timer can be cleared. `cancel()` ends the sleep early: the
 * promise resolves at once and the timer is released.
 */
export function cancellableSleep(delay: number): {
  promise: Promise<void>;
  cancel: () => void;
} {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let wake!: () => void;
  const promise = new Promise<void>((resolve) => {
    wake = resolve;
    timer = setTimeout(resolve, delay);
  });
  return {
    promise,
    cancel: () => {
      clearTimeout(timer);
      wake();
    },
  };
}

/**
 * Race `promise` against a timer of `delay` ms, which resolves to `onTimeout`.
 * The timer is cleared once the race settles, so a promise that wins does not
 * leave it armed for the rest of `delay`.
 */
export async function raceTimeout<T, U>(
  promise: Promise<T>,
  delay: number,
  onTimeout: U,
): Promise<T | U> {
  const timer = cancellableSleep(delay);
  try {
    return await Promise.race([promise, timer.promise.then(() => onTimeout)]);
  } finally {
    timer.cancel();
  }
}
