import { createSignal, onSettled } from "solid-js";

import type { Accessor } from "solid-js";

/**
 * `false` on a server and in the first render of the browser, which has to match
 * the server's, and `true` once the component is on the page: a server runs no
 * `onSettled`. `<ClientOnly>` and `<ServerOnly>` stand on it.
 */
export function createMountedSignal(): Accessor<boolean> {
  const [mounted, setMounted] = createSignal(false);

  onSettled(() => {
    setMounted(true);
  });

  return mounted;
}
