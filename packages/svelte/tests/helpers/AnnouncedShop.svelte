<script lang="ts">
  import { RouterProvider } from "@real-router/svelte";

  import AnnouncedShopPage from "./AnnouncedShopPage.svelte";

  import type { RouteAnnouncerOptions } from "../../src/dom-utils";
  import type { Router } from "@real-router/core";

  const {
    router,
    announceNavigation,
  }: { router: Router; announceNavigation: boolean | RouteAnnouncerOptions } =
    $props();
</script>

<RouterProvider {router} {announceNavigation}>
  <AnnouncedShopPage />
</RouterProvider>
