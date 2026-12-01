import type { Store } from "../../../../../../shared/store";

/**
 * Loads `key` into `store`, unless the store already holds it: on the client
 * after hydration it holds what the server's snapshot carried, and after an
 * earlier visit what that visit loaded.
 *
 * The store tracks the load, so the server's `settled()` waits for it. The
 * route hook returns it, so `lifecycle-plugin` reports a failed load to the
 * router's logger and leaves out the hook's own abort.
 */
export function load(
  store: Store,
  key: string,
  fetchValue: () => Promise<unknown>,
): Promise<void> | undefined {
  if (store.get(key) !== undefined) {
    return undefined;
  }

  const work = fetchValue().then((value) => {
    // `null` keeps a missing product in the store and in its snapshot,
    // where `undefined` would drop out of the JSON.
    store.set(key, value ?? null);
  });

  store.track(work);

  return work;
}
