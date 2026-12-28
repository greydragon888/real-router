<script lang="ts">
  import { RouteView } from "@real-router/svelte";

  import TestRouterProvider from "./TestRouterProvider.svelte";

  import type { Router } from "@real-router/core";

  let {
    router,
    swapped,
  }: {
    router: Router;
    /** What the app gives the view another snippet for: `home`, `self`, `notFound`. */
    swapped?: string;
  } = $props();

  const lasts = (_node: Element): { duration: number } => ({ duration: 1 });
</script>

{#snippet home()}<div out:lasts>Home</div>{/snippet}
{#snippet self()}<div out:lasts>Self</div>{/snippet}
{#snippet missing()}<div out:lasts>Not found</div>{/snippet}
{#snippet other()}<div out:lasts>Other</div>{/snippet}

<TestRouterProvider {router}>
  <RouteView
    nodeName=""
    home={swapped === "home" ? other : home}
    self={swapped === "self" ? other : self}
    notFound={swapped === "notFound" ? other : missing}
  />
</TestRouterProvider>
