<script lang="ts">
  import { Lazy, RouterProvider, RouteView } from "@real-router/svelte";

  import type { Router } from "@real-router/core";
  import type { Component } from "svelte";

  const {
    router,
    loader,
    announceNavigation = true,
  }: {
    router: Router;
    loader: () => Promise<{ default: Component }>;
    announceNavigation?: true | { getAnnouncementText: () => string };
  } = $props();
</script>

<RouterProvider {router} {announceNavigation}>
  <RouteView nodeName="">
    {#snippet home()}<h1>Home</h1>{/snippet}
    {#snippet about()}<Lazy {loader} />{/snippet}
  </RouteView>
</RouterProvider>
