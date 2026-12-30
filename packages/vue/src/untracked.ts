import { ReactiveEffect } from "vue";

/**
 * Runs `fn` so that what it reads is no dependency of the effect that it is called in.
 * Vue exports no function for that: an effect of its own takes the reads, and ends.
 */
export function untracked<T>(fn: () => T): T {
  const reader = new ReactiveEffect(fn);

  try {
    return reader.run();
  } finally {
    reader.stop();
  }
}
