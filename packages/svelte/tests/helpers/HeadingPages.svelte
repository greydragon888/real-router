<!-- Two pages, each under its heading if it has one, and a header with another. -->
<script lang="ts">
  import { RouterProvider, RouteView } from "@real-router/svelte";

  import type { Router } from "@real-router/core";

  const {
    router,
    headings,
  }: {
    router: Router;
    headings: { header?: string; home?: string; about?: string };
  } = $props();
</script>

<RouterProvider {router} announceNavigation>
  {#if headings.header}<h1>{headings.header}</h1>{/if}
  <RouteView nodeName="">
    {#snippet home()}
      {#if headings.home}<h1>{headings.home}</h1>{:else}<p>No heading</p>{/if}
    {/snippet}
    {#snippet about()}
      {#if headings.about}<h1>{headings.about}</h1>{:else}<p>No heading</p>{/if}
    {/snippet}
  </RouteView>
</RouterProvider>
