import { useEffect, useLayoutEffect, useState } from "preact/hooks";

/** What stops the early listeners, those that hear a store ahead of the paint. */
const early = new Set<() => void>();

/** Stops those that are left after 100 ms. Runs while there are any. */
let timer: ReturnType<typeof setTimeout> | undefined;

const stopLeft = (): void => {
  early.forEach((stop) => {
    stop();
  });
};

/**
 * Subscribes for the time until the paint. The timer stops what a render that
 * suspended has left. It may also come before a `useEffect` that is late, which
 * then finds what the component has missed.
 */
function subscribeEarly(
  subscribe: (onStoreChange: () => void) => () => void,
  drawIfChanged: () => void,
): () => void {
  // A function of its own: a store that keeps its listeners in a `Set` would
  // take the one of the `useEffect` for the same listener.
  const unsubscribe = subscribe(() => {
    drawIfChanged();
  });
  const stop = (): void => {
    if (early.delete(stop)) {
      unsubscribe();

      if (early.size === 0) {
        clearTimeout(timer);
      }
    }
  };

  if (early.size === 0) {
    timer = setTimeout(stopLeft, 100);
  }

  early.add(stop);

  return stop;
}

/** What the last commit of a component shows. Empty before its first commit. */
interface Shown<T> {
  value?: T;
  getSnapshot?: () => T;
  stopEarly?: () => void;
}

/**
 * Shows a store's snapshot: reads it on every render, and draws the component
 * again when it changes.
 *
 * `preact/compat` has a hook of this name and algorithm, but it subscribes in
 * `useEffect`, which Preact runs after the paint. A component that has just
 * mounted would miss a navigation that lands in between, such as the second of
 * two in a row, and be painted on the route before it. This one also listens
 * before the paint, from `useLayoutEffect` on (#3270).
 *
 * That listener cannot stay. Preact runs the layout effects of a render that
 * suspended with those of its retry and never cleans them up, while it drops the
 * `useEffect` of such a render (#3470).
 *
 * `getSnapshot` returns one reference while nothing has changed, as the sources
 * of `@real-router/sources` do: a fresh object on every call never settles.
 */
export function useSyncExternalStore<T>(
  subscribe: (onStoreChange: () => void) => () => void,
  getSnapshot: () => T,
): T {
  const value = getSnapshot();
  // `shown` is one object for the life of the component.
  const [{ shown }, draw] = useState<{ shown: Shown<T> }>({ shown: {} });

  // Draws nothing before the first commit. When a page that hydrates is drawn
  // again while it waits, Preact runs the `useEffect` of that render as it starts
  // the next one, and a state set there makes it drop the layout effects whose
  // deps have not changed.
  const drawIfChanged = (): void => {
    if (shown.getSnapshot && !Object.is(shown.value, shown.getSnapshot())) {
      draw({ shown });
    }
  };

  // The store may have changed between the render and this commit. No deps: the
  // page may set a state of its own in such a `useEffect`.
  useLayoutEffect(() => {
    shown.value = value;
    shown.getSnapshot = getSnapshot;
    drawIfChanged();
  });

  useLayoutEffect(() => {
    shown.stopEarly = subscribeEarly(subscribe, drawIfChanged);

    return shown.stopEarly;
  }, [subscribe]);

  useEffect(() => {
    const unsubscribe = subscribe(drawIfChanged);

    shown.stopEarly?.();
    drawIfChanged();

    return unsubscribe;
  }, [subscribe]);

  return value;
}
