import { RouterError } from "@real-router/core";

import type { State } from "@real-router/core";

export interface ErrorEntry {
  /** The code of the router's refusal; the name of an error a guard threw. */
  code: string;
  message: string;
  path: string | undefined;
  time: number;
}

let entries: readonly ErrorEntry[] = [];
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((fn) => {
    fn();
  });
}

export const errorStore = {
  // What a guard throws arrives as it was thrown, with no `code` or `path`.
  add(err: Error) {
    const refusal = err instanceof RouterError ? err : undefined;

    entries = [
      ...entries,
      {
        code: refusal?.code ?? err.name,
        message: err.message,
        path: refusal?.path,
        time: Date.now(),
      },
    ];
    notify();
  },
  addCancel(toState: State, _fromState: State | undefined) {
    entries = [
      ...entries,
      {
        code: "TRANSITION_CANCELLED",
        message: `Navigation to ${toState.name} was cancelled`,
        path: toState.path,
        time: Date.now(),
      },
    ];
    notify();
  },
  getAll: () => entries,
  subscribe(fn: () => void) {
    listeners.add(fn);

    return () => listeners.delete(fn);
  },
};
