<script lang="ts">
  import { RouterProvider } from "@real-router/svelte";

  import type { Router } from "@real-router/core";
  import type { ComponentProps } from "svelte";

  // An app that replaces the options of its provider as its own state changes. It
  // hands them over as one object, so the provider's `router` comes from the same
  // spread as they do.
  let {
    router,
    options,
  }: {
    router: Router;
    options: (
      step: number,
    ) => Partial<Omit<ComponentProps<typeof RouterProvider>, "children">>;
  } = $props();

  let step = $state(0);

  export function next(): void {
    step += 1;
  }
</script>

<RouterProvider {router} {...options(step)}>
  <div data-testid="child"></div>
</RouterProvider>
