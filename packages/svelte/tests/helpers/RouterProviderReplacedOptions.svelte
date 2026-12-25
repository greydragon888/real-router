<script lang="ts">
  import { RouterProvider } from "@real-router/svelte";

  import type { Router } from "@real-router/core";
  import type { ComponentProps } from "svelte";

  // An app that replaces the options of its provider as its own state changes.
  // `rerender` of the testing library cannot stand for it: that replaces every
  // prop, `router` among them, and so builds each utility again.
  let {
    router,
    options,
  }: {
    router: Router;
    options: (
      step: number,
    ) => Pick<
      ComponentProps<typeof RouterProvider>,
      "announceNavigation" | "scrollRestoration"
    >;
  } = $props();

  let step = $state(0);

  export function next(): void {
    step += 1;
  }
</script>

<RouterProvider
  {router}
  announceNavigation={options(step).announceNavigation}
  scrollRestoration={options(step).scrollRestoration}
>
  <div data-testid="child"></div>
</RouterProvider>
