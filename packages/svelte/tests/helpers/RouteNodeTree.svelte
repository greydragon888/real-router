<script lang="ts">
  import RouterProvider from "../../src/RouterProvider.svelte";
  import RouteNodeCapture from "./RouteNodeCapture.svelte";

  import type { Router } from "@real-router/core";

  let {
    router,
    nodeName,
    consumers,
  }: { router: Router; nodeName: string; consumers: number } = $props();

  const ignore = (): void => {};
</script>

<RouterProvider {router}>
  {#each { length: consumers }}
    <RouteNodeCapture {nodeName} onCapture={ignore} />
  {/each}
</RouterProvider>
