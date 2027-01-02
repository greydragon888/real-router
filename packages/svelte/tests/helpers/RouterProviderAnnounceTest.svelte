<script lang="ts">
  import { RouterProvider } from "@real-router/svelte";

  import type { Router } from "@real-router/core";
  import type { RouteAnnouncerOptions } from "@real-router/svelte";

  let {
    router,
    announceNavigation = false,
  }: {
    router: Router;
    announceNavigation?: boolean | RouteAnnouncerOptions;
  } = $props();
</script>

<RouterProvider {router} {announceNavigation}>
  <div data-testid="child"></div>
</RouterProvider>
