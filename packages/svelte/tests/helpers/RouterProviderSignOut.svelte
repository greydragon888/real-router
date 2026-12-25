<script lang="ts">
  import { untrack } from "svelte";

  import { RouterProvider } from "@real-router/svelte";

  import type { Router } from "@real-router/core";

  // An app that keeps the options of its provider in state, and whose effect
  // sends a visitor who has signed out to a public page.
  let {
    router,
    boxes,
  }: {
    router: Router;
    boxes: [() => HTMLElement, () => HTMLElement];
  } = $props();

  let signedIn = $state(true);
  let runs = 0;

  const scroll = $state(untrack(() => ({ scrollContainer: boxes[0] })));

  $effect(() => {
    runs += 1;

    if (!signedIn) {
      void router.navigate("about");
    }
  });

  export function signOut(): void {
    signedIn = false;
  }

  export function nextBox(): void {
    scroll.scrollContainer = boxes[1];
  }

  export function effectRuns(): number {
    return runs;
  }
</script>

<RouterProvider {router} scrollRestoration={scroll}>
  <div data-testid="child"></div>
</RouterProvider>
