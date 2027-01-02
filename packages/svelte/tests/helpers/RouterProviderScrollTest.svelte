<script lang="ts">
  import { RouterProvider } from "@real-router/svelte";

  import type { Router } from "@real-router/core";
  import type { ScrollRestorationOptions } from "@real-router/svelte";

  let {
    router,
    scrollRestoration,
  }: {
    router: Router;
    scrollRestoration?: ScrollRestorationOptions;
  } = $props();
</script>

{#if scrollRestoration}
  <RouterProvider {router} {scrollRestoration}>
    <div data-testid="child"></div>
  </RouterProvider>
{:else}
  <RouterProvider {router}>
    <div data-testid="child"></div>
  </RouterProvider>
{/if}
