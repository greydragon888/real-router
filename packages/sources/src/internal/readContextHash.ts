import type { State } from "@real-router/core";

/**
 * @internal
 *
 * Reads the URL fragment published by `browser-plugin` / `navigation-plugin`
 * on a router state. The plugins claim the `"url"` namespace via
 * `state.context.url` and the `hash` field carries the **decoded** fragment.
 *
 * Returns:
 * - `undefined` — no plugin claimed the `"url"` namespace (hash-plugin runtime,
 *   memory-plugin, SSR before hydration) OR there is no state;
 * - `""` — the URL namespace exists but the fragment is empty
 *   (browser-plugin on a hash-less URL).
 *
 * A caller that reads "no namespace" as "no fragment" coalesces with `?? ""`.
 */
export function readContextHash(state: State | undefined): string | undefined {
  const ctx = state?.context as { url?: { hash?: string } } | undefined;

  return ctx?.url?.hash;
}
