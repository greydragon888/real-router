<script lang="ts">
  import { RouterProvider } from "@real-router/svelte";

  import RouteCapture from "./RouteCapture.svelte";
  import RouteNodeCapture from "./RouteNodeCapture.svelte";

  import type { Router } from "@real-router/core";
  import type { RouteContext } from "@real-router/svelte";

  // #778 P1 fixture: the only reader of the route, or of the root node, gated
  // behind a plain `{#if show}` under the real RouterProvider.
  let {
    router,
    show,
    reader,
  }: { router: Router; show: boolean; reader: "useRoute()" | "useRouteNode()" } =
    $props();

  const noop = (_ctx: RouteContext): void => {};
</script>

<RouterProvider {router}>
  {#if !show}
    <div data-testid="off">off</div>
  {:else if reader === "useRoute()"}
    <RouteCapture onCapture={noop} />
  {:else}
    <RouteNodeCapture nodeName="" onCapture={noop} />
  {/if}
</RouterProvider>
