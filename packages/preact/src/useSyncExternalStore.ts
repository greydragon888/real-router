import { useLayoutEffect, useState } from "preact/hooks";

/**
 * Shows a store's snapshot: reads it on every render, and draws the component
 * again when it changes.
 *
 * `preact/compat` has a hook of this name and algorithm, but it subscribes in
 * `useEffect`, which Preact runs after the paint. A component that has just
 * mounted would miss a navigation that lands in between, such as the second of
 * two in a row, and be painted on the route before it. This one subscribes in
 * `useLayoutEffect`, before the paint (#3270).
 *
 * `getSnapshot` returns one reference while nothing has changed, as the sources
 * of `@real-router/sources` do: a fresh object on every call never settles.
 */
export function useSyncExternalStore<T>(
  subscribe: (onStoreChange: () => void) => () => void,
  getSnapshot: () => T,
): T {
  const value = getSnapshot();
  // `shown` is one object for the life of the component: what its last commit
  // shows, and where that came from.
  const [{ shown }, draw] = useState({ shown: { value, getSnapshot } });

  const drawIfChanged = (): void => {
    if (!Object.is(shown.value, shown.getSnapshot())) {
      draw({ shown });
    }
  };

  // The store may have changed between the render and this commit.
  useLayoutEffect(() => {
    shown.value = value;
    shown.getSnapshot = getSnapshot;
    drawIfChanged();
  }, [value, getSnapshot]);

  useLayoutEffect(() => subscribe(drawIfChanged), [subscribe]);

  return value;
}
