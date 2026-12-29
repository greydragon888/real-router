<script lang="ts">
  import { RouterProvider } from "@real-router/svelte";

  import RouteNodeEffect from "./RouteNodeEffect.svelte";

  import type { Router } from "@real-router/core";

  let {
    router,
    show,
    nodeName,
    onRoute,
  }: {
    router: Router;
    show: boolean;
    nodeName: string;
    onRoute: (name: string | undefined) => void;
  } = $props();
</script>

<RouterProvider {router}>
  {#if show}<RouteNodeEffect {nodeName} {onRoute} />{/if}
</RouterProvider>
