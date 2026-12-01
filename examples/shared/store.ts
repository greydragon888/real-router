export interface Store {
  get: (key: string) => unknown;
  set: (key: string, value: unknown) => void;
  subscribe: (listener: () => void) => () => void;
  clear: () => void;
  /** Counts `work` as pending until it settles, whatever its outcome. */
  track: (work: PromiseLike<unknown>) => void;
  /** Resolves once no tracked work is pending, work tracked meanwhile included. */
  settled: () => Promise<void>;
  /** The data as a plain object — what a server sends for the client's store. */
  snapshot: () => Record<string, unknown>;
}

/**
 * A store of its own, filled from `initial`: one per server request, or the
 * client's, made from the snapshot the server sent.
 */
export function createStore(initial: Record<string, unknown> = {}): Store {
  const data = new Map<string, unknown>(Object.entries(initial));
  const listeners = new Set<() => void>();
  const pending = new Set<Promise<void>>();

  const notify = (): void => {
    listeners.forEach((listener) => {
      listener();
    });
  };

  return {
    get: (key) => data.get(key),
    set: (key, value) => {
      data.set(key, value);
      notify();
    },
    subscribe: (listener) => {
      listeners.add(listener);

      return (): void => {
        listeners.delete(listener);
      };
    },
    clear: () => {
      data.clear();
      notify();
    },
    track: (work) => {
      const done = Promise.resolve(work).then(
        () => {
          pending.delete(done);
        },
        () => {
          pending.delete(done);
        },
      );

      pending.add(done);
    },
    settled: async () => {
      while (pending.size > 0) {
        await Promise.all(pending);
      }
    },
    snapshot: () => Object.fromEntries(data),
  };
}

/** The store of a client-only app: one per page. */
export const store: Store = createStore();
