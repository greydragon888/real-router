<script lang="ts">
  import { RouterProvider } from "@real-router/svelte";

  import AnnouncedShopPage from "./AnnouncedShopPage.svelte";

  import type { Router } from "@real-router/core";
  import type { RouteAnnouncerOptions } from "@real-router/svelte";

  const {
    router,
    announceNavigation,
  }: { router: Router; announceNavigation: boolean | RouteAnnouncerOptions } =
    $props();
</script>

<RouterProvider {router} {announceNavigation}>
  <AnnouncedShopPage />
</RouterProvider>
