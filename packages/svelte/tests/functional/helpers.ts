import { onTestFinished, vi } from "vitest";

/**
 * Between two listeners of a user's event a browser runs the microtasks, and Svelte
 * renders in one. jsdom runs them after the last listener, so here each one ends
 * with those that it has queued.
 */
export function runMicrotasksAfterEachListener(): void {
  const { addEventListener, removeEventListener } = EventTarget.prototype;
  const { queueMicrotask } = globalThis;
  const wrappers = new Map<unknown, EventListener>();
  const added: (() => void)[] = [];
  const queued: (() => void)[] = [];
  let depth = 0;

  vi.stubGlobal("queueMicrotask", (task: () => void) => {
    if (depth === 0) {
      queueMicrotask(task);
    } else {
      queued.push(task);
    }
  });
  onTestFinished(() => {
    vi.unstubAllGlobals();

    for (const remove of added) {
      remove();
    }
  });

  vi.spyOn(EventTarget.prototype, "addEventListener").mockImplementation(
    function (this: EventTarget, type, listener, options) {
      const wrapper =
        wrappers.get(listener) ??
        function (this: EventTarget, event: Event) {
          depth++;

          try {
            (listener as EventListener).call(this, event);
          } finally {
            // Not while the listener of another event waits for this one.
            while (depth === 1 && queued.length > 0) {
              queued.shift()!();
            }

            depth--;
          }
        };

      wrappers.set(listener, wrapper);
      addEventListener.call(this, type, wrapper, options);
      added.push(() => {
        removeEventListener.call(this, type, wrapper, options);
      });
    },
  );
  vi.spyOn(EventTarget.prototype, "removeEventListener").mockImplementation(
    function (this: EventTarget, type, listener, options) {
      removeEventListener.call(
        this,
        type,
        wrappers.get(listener) ?? listener,
        options,
      );
    },
  );
}
